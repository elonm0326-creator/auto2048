/*
 * 自动合并引擎。内部用指数 1 … 17 表示数字 2 … 131072。
 * 方向为左、上、右、下。所有棋盘以行优先顺序存放。
 */
'use strict';
const LINES = [[0,4,1],[0,1,4],[3,4,-1],[12,1,-4]].map(([a,b,c])=>
  Array.from({length:16},(_,i)=>a+b*(i>>2)+c*(i&3)));
const SNAKE = [0,1,2,3,7,6,5,4,8,9,10,11,15,14,13,12];
const real = b => Array.from(b,x=>x?1<<x:0);
const same = (a,b) => a.every((value,i)=>value===b[i]);
const pop = x => { let n=0; while(x){n++;x&=x-1;} return n; };
const WIN = 3932100;
const LAST = 262140;

// 从靠近移动方向的边界开始依次处理。q 清零可防止同一步连并。
function slide(b,d,out) {
  const l=LINES[d];
  out.fill(0);
  let changed=false, gain=0;
  for(let i=0;i<16;i+=4){
    let j=i,q=0;
    for(let k=i;k<i+4;k++){
      const t=b[l[k]];
      if(!t) continue;
      if(t===q){
        gain+=1<<++out[l[j-1]];
        q=0;
        changed=true;
      }else{
        if(k!==j) changed=true;
        out[l[j++]]=q=t;
      }
    }
  }
  return changed?gain:-1;
}

// 到达 64 的倍数时，保留一个适合进位的尾部；保留空格可避免无效滑动。
function anchor(mass) {
  const b=new Uint8Array(16);
  let n=0;
  for(let j=17;j>=6;j--) if((mass-64)&(1<<j)) b[SNAKE[n++]]=j;
  const tail=n===11?[5,4,3,2,2]:[5,4,3,2,1,1];
  for(const t of tail) b[SNAKE[n++]]=t;
  if(n===14){b[SNAKE[12]]=0;b[SNAKE[14]]=1;}
  return b;
}

// 将相邻两格是否逆序、能否合成变为查表操作。
const pairCost=new Int32Array(32*32);
for(let p=0;p<=20;p++) for(let t=1;t<=17;t++){
  pairCost[(p<<5)+t]=(1<<t)*(t>p?-24*(t-p):t===p?3:0);
}

// 先给滑动结果打分，再根据新数字相邻的两格增量更新。
// SNAKE 既是路径表，也是格号到路径序号的逆置换。
function evaluate(b){
  let r=0,p=20;
  for(let j=0;j<16;j++){
    const t=b[SNAKE[j]];
    if(t) r+=(17-j)*(1<<t)*t-15+pairCost[(p<<5)+t];
    p=t;
  }
  return r;
}
function extra(b,i,t){
  const j=SNAKE[i],p=j?b[SNAKE[j-1]]:20,q=j<15?b[SNAKE[j+1]]:0;
  return (17-j)*(1<<t)*t-15+pairCost[(p<<5)+t]+pairCost[(t<<5)+q]-pairCost[q];
}
// 以 2 为单位。若二进制已有 16 个 1，则只能占满 16 格且没有相等的数字。
// 走到这些质量就会死局，所以在前一步必须保留一个 4，跳过死局。
function spawnRanks(mass,end) {
  const out=[];
  while(mass<end){
    const exponent=pop((mass>>1)+1)===16?2:1;
    mass+=1<<exponent;
    out.push(exponent);
  }
  return out;
}

// 束搜索只负责规划。每一层去重，保留能让大数靠近角落、顺序连续的候选。
// 先搜小束宽，如果没有连接到下一个目标局面才加宽重搜。
function plan(start,goal,ranks,width) {
  let layer=[{b:start}];
  const next=new Uint8Array(16);
  for(let k=0;k<ranks.length;k++){
    const pool=[],tile=ranks[k],last=k===ranks.length-1;
    let threshold=-Infinity;
    for(const par of layer){
      for(let d=0;d<4;d++){
        if(slide(par.b,d,next)<0) continue;
        const base=last?0:evaluate(next);
        for(let i=0;i<16;i++) if(next[i]===0){
          if(last){
            if(goal[i]!==tile)continue;
            next[i]=tile;
            if(same(goal,next)){
              const actions=[d*16+i];
              for(let p=par;p.prev;p=p.prev) actions.push(p.action);
              return actions.reverse();
            }
            next[i]=0;
            continue;
          }
          const r=base+extra(next,i,tile);
          if(r<=threshold) continue;
          // 等分保持枚举顺序，只对有机会保留的同分局面去重。
          let lo=0,hi=pool.length;
          while(lo<hi){
            const mid=(lo+hi)>>1;
            if(pool[mid].r>=r)lo=mid+1;
            else hi=mid;
          }
          next[i]=tile;
          let duplicate=false;
          for(let j=lo-1;j>=0&&pool[j].r===r;j--){
            const other=pool[j].b;
            if(other[i]!==tile)continue;
            let h=0;
            while(h<16&&other[h]===next[h])h++;
            if(h===16){duplicate=true;break;}
          }
          if(!duplicate){
            const entry=pool.length===width?pool.pop():{b:new Uint8Array(16),prev:null,r:0,action:0};
            entry.b.set(next);
            entry.r=r;
            entry.prev=par;
            entry.action=d*16+i;
            for(let h=pool.length;h>lo;h--)pool[h]=pool[h-1];
            pool[lo]=entry;
            if(pool.length===width)threshold=pool[width-1].r;
          }
          next[i]=0;
        }
      }
    }
    if(!pool.length) return null;
    layer=pool;
  }
  return null;
}

class Planner {
  constructor(){ this.memo=new Map(); }
  route(board,mass) {
    const end=mass===4?64:Math.min(mass+64,LAST);
    const ranks=spawnRanks(mass,end);
    const goal=end===LAST?Uint8Array.from(SNAKE,(_,i)=>17-SNAKE[i]):anchor(end);
    let b=board, g=goal, key='';
    if(mass!==4&&end!==LAST){
      // 高位在本段保持不动，只需区分固定前缀的长度和会被合并的末尾连续位数。
      const q=mass/64-1;
      const carry=pop(q^(q+1))-1, fixed=pop(q)-carry;
      key=fixed*16+carry;
      if(this.memo.has(key)) return {goal,ranks,actions:this.memo.get(key)};
      const small=(((1<<fixed)-1)<<(carry+1))+(1<<carry)-1;
      b=anchor((small+1)*64);
      g=anchor((small+2)*64);
    }
    // 连续进位穿越多行时直接扩大搜索宽度，避免反复探索同一批窄分支。
    const fixed=key>>4, carry=key&15;
    let width=5;
    if(mass===4) width=100;
    else if(key!==''){
      if(fixed===0) width=carry>=8?10:50;
      else if(fixed===1&&carry>=8)width=50;
      else if(fixed===2&&carry>=2)width=carry===5||carry>=8?250:100;
      else if(fixed===3)width=carry<5?100:10;
    }
    for(const w of [5,10,20,50,100,250,500]){
      if(w<width)continue;
      const actions=plan(b,g,ranks,w);
      if(actions){
        if(key!=='') this.memo.set(key,actions);
        return {goal,ranks,actions};
      }
    }
    throw Error('无法连接到下一段棋局');
  }
}

// xorshift32，导出的随机种子可用于逐次复算重试过程。
class Random {
  constructor(seed){ this.state=seed>>>0||1; }
  draw(){
    let x=this.state;
    x^=x<<13;x^=x>>>17;x^=x<<5;
    this.state=x>>>0;
    return this.state/4294967296;
  }
}

class Game {
  constructor(seed,planner=new Planner()){
    this.seed=seed>>>0||1;
    this.random=new Random(this.seed);
    this.planner=planner;
    this.board=new Uint8Array(16);
    this.trial=new Uint8Array(16);
    this.empty=new Uint8Array(16);
    this.score=0;
    this.mass=4;
    this.undos=0;
    this.steps=0;
    this.done=false;
    this.segment=null;
    this.log=new Uint8Array(131072);
    const first=Math.floor(this.random.draw()*16);
    const second=Math.floor(this.random.draw()*15);
    this.board[first]=this.board[second+(second>=first)]=1;
    this.initial=real(this.board);
  }
  advance() {
    if(this.done) return;
    if(!this.segment){
      this.segment=this.planner.route(this.board,this.mass);
      this.index=0;
    }
    const {actions,ranks,goal}=this.segment;
    const action=actions[this.index],d=action>>4,i=action&15;
    const want=ranks[this.index];
    // 写时复制。滑动、合并、随机生成新数字都在副本上执行。悔棋直接丢弃副本，
    // 主棋盘、步数和分数原封不动。随机数流继续前进。
    for(;;){
      const gain=slide(this.board,d,this.trial);
      if(gain<0||this.trial[i]) throw Error('移动校验未通过');
      let n=0;
      for(let j=0;j<16;j++) if(!this.trial[j]) this.empty[n++]=j;
      const pos=this.empty[Math.floor(this.random.draw()*n)];
      const tile=this.random.draw()<0.9?1:2;
      this.trial[pos]=tile;
      if(pos!==i||tile!==want){
        this.undos++;
        continue;
      }
      const previous=this.board;
      this.board=this.trial;
      this.trial=previous;
      this.score+=gain;
      this.mass+=1<<tile;
      this.log[this.steps++]=action|((tile-1)<<6);
      break;
    }
    if(++this.index===actions.length){
      if(!same(goal,this.board)) throw Error('目标棋盘校验未通过');
      this.segment=null;
      if(this.mass===LAST){
        if(this.score!==WIN) throw Error('最终计分校验未通过');
        this.done=true;
      }
    }
  }
  snapshot(){
    return {seed:this.seed,board:real(this.board),score:this.score,steps:this.steps,
      undos:this.undos,mass:this.mass,done:this.done,last:this.steps?this.log[this.steps-1]:null};
  }
  replay(){
    return {...this.snapshot(),initial:this.initial,
      moves:Array.from(this.log.subarray(0,this.steps),a=>[(a>>4)&3,a&15,a&64?4:2])};
  }
}

// 只把已保留的局面送到界面，避免在高速时挤满主线程。
const auditReplay=(()=>{
  

// 依次从左、上、右、下四个方向的边缘向棋盘内部读数。
const lines = [
  [0, 4, 1], [0, 1, 4], [3, 4, -1], [12, 1, -4],
].map(([start, stride, step]) => Array.from({length: 4}, (_, row) =>
  Array.from({length: 4}, (_, col) => start + stride * row + step * col)));

function slide(board, direction) {
  const next = Array(16).fill(0);
  let points = 0;
  for (const line of lines[direction]) {
    const tiles = line.map(i => board[i]).filter(Boolean);
    let out = 0;
    for (let j = 0; j < tiles.length; j++) {
      let value = tiles[j];
      if (tiles[j + 1] === value) {
        value *= 2;
        j++;  // 一次滑动中已经合并的数字不能再次合并。
        points += value;
      }
      next[line[out++]] = value;
    }
  }
  return {next, points};
}

// 直接使用 xorshift32 的无符号整数结果，按空格从小到大的序号抽样。
function randomStream(seed) {
  let x = seed;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return x >>> 0;
  };
}

function checkOpening(draw, initial) {
  const free = Array.from({length: 16}, (_, i) => i);
  for (let i = 0; i < 2; i++) {
    const [cell] = free.splice(Math.floor(draw() * free.length / 2 ** 32), 1);
    if (initial[cell] !== 2) throw new Error('随机种子与开局不符');
  }
}

function verifyReplay({initial, moves, score, board, seed, undos, steps}, onPosition) {
  if (!Array.isArray(initial) || initial.length !== 16 ||
      !initial.every(v => v === 0 || v === 2 || v === 4) ||
      initial.filter(Boolean).length !== 2) {
    throw new Error('开局须有 16 格且恰好有两个数字，每个只能是 2 或 4');
  }
  if (!Array.isArray(moves)) throw new Error('缺少 moves 数组');
  let draw;
  let rejected = 0;
  if (seed !== undefined || undos !== undefined) {
    if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff)
      throw new Error('随机种子须为非零 32 位无符号整数');
    if (!Number.isInteger(undos) || undos < 0 || undos > 10_000_000)
      throw new Error('悔棋数无效或超出校验安全上限（1000 万次）');
    if (steps !== moves.length) throw new Error('有效步数与走法记录长度不符');
    draw = randomStream(seed);
    checkOpening(draw, initial);
  }
  let current = initial;
  let total = 0;
  let fours = 0;
  onPosition?.(0, current, total, rejected);
  for (let k = 0; k < moves.length; k++) {
    const move = moves[k];
    if (!Array.isArray(move) || move.length !== 3) throw new Error(`第 ${k + 1} 步记录格式错误`);
    const [direction, index, value] = move;
    if (!Number.isInteger(direction) || direction < 0 || direction > 3)
      throw new Error(`第 ${k + 1} 步方向无效`);
    const {next, points} = slide(current, direction);
    if (next.every((v, i) => current[i] === v))
      throw new Error(`第 ${k + 1} 步棋盘没有变化`);
    if (!Number.isInteger(index) || next[index] !== 0 || (value !== 2 && value !== 4))
      throw new Error(`第 ${k + 1} 步新数字的落点或数值无效`);
    if (draw) {
      const free = [];
      for (let i = 0; i < 16; i++) if (next[i] === 0) free.push(i);
      // 每次悔棋后按原方向重走，合并后的空格不变。每次都要消耗两个随机数。
      for (;;) {
        const cell = free[Math.floor(draw() * free.length / 2 ** 32)];
        const tile = draw() < 0.9 * 2 ** 32 ? 2 : 4;
        if (cell === index && tile === value) break;
        if (++rejected > undos) throw new Error(`第 ${k + 1} 步复算悔棋数已超出记录`);
      }
    }
    next[index] = value;
    if (value === 4) fours++;
    current = next;
    total += points;
    onPosition?.(k + 1, current, total, rejected);
  }
  if (total !== score) throw new Error(`得分不匹配，复算为 ${total}，记录为 ${score}`);
  if (draw && rejected !== undos) throw new Error(`悔棋数不匹配，复算为 ${rejected}，记录为 ${undos}`);
  if (!Array.isArray(board) || board.length !== 16 || current.some((v, i) => v !== board[i]))
    throw new Error(`末局不匹配，复算为 [${current}]`);
  return {moves: moves.length, score: total, maxTile: Math.max(...current),
          ...(draw ? {seed, undos: rejected, attempts: moves.length + rejected} : {}),
          spawns: {2: moves.length - fours, 4: fours}, board: current};
}


  return verifyReplay;
})();
function review(){
  // 用单独的滑动与计分实现重新演算，避免直接读取求解器的中间棋盘。
  const n=game.steps+1;
  const boards=new Uint8Array(n*16),scores=new Uint32Array(n),retries=new Uint32Array(n);
  const actions=game.log.slice(0,n-1);
  const marks=[0,0,0];
  let previous=0;
  const summary=auditReplay(game.replay(),(k,b,total,rejected)=>{
    for(let j=0;j<16;j++)boards[k*16+j]=b[j]?Math.log2(b[j]):0;
    scores[k]=total;
    retries[k]=rejected-previous;
    previous=rejected;
    if(!marks[0]&&b.includes(2048))marks[0]=k;
    if(!marks[1]&&total>1500000)marks[1]=k;
    if(!marks[2]&&b.includes(131072))marks[2]=k;
  });
  self.postMessage({review:{boards,scores,retries,actions,marks,summary},seed:game.seed},
    [boards.buffer,scores.buffer,retries.buffer,actions.buffer]);
}
const planner=new Planner();
let game, timer, rate, lastClock, credit;
let running=false, lastFrame=0;
function frame(){
  lastFrame=performance.now();
  self.postMessage(game.snapshot());
}
function tick(){
  if(!running) return;
  try{
    const now=performance.now();
    const dt=now-lastClock;
    lastClock=now;
    if(rate) credit=Math.min(credit+dt*rate/1000,Math.max(2,rate/4));
    let advanced=0;
    while(!game.done&&(!rate||credit>=1)){
      game.advance();
      if(rate) credit--;
      advanced++;
      if((advanced&31)===1&&performance.now()-now>10) break;
    }
    if(game.done) running=false;
    if(game.done||advanced&&(rate<=20&&rate>0||performance.now()-lastFrame>32)) frame();
    if(running) timer=setTimeout(tick,rate?Math.max(0, Math.min(40,Math.floor((1-credit)*1000/rate))):0);
  }catch(err){
    running=false;
    self.postMessage({error:err.message});
  }
}
self.onmessage=e=>{
  const m=e.data;
  if(m.type==='init'){
    clearTimeout(timer);
    game=new Game(m.seed,planner);
    rate=m.rate;
    running=false;
    frame();
  }else if(m.type==='run'&&!running&&!game.done){
    running=true;
    lastClock=performance.now();
    credit=1;
    tick();
  }else if(m.type==='pause'){
    clearTimeout(timer);
    running=false;
    frame();
  }else if(m.type==='rate'){
    rate=m.rate;
    lastClock=performance.now();
    credit=0;
  }else if(m.type==='review'){
    try{review();}catch(err){self.postMessage({reviewError:err.message});}
  }else if(m.type==='export'){
    self.postMessage({json:JSON.stringify(game.replay())});
  }
};
