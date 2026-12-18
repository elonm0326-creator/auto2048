'use strict';
const $=id=>document.getElementById(id);
function preference(key,fallback){
  try{ return localStorage.getItem('auto48.'+key)??fallback; }catch{return fallback;}
}
function remember(key,value){
  try{localStorage.setItem('auto48.'+key,String(value));}catch{}
}
const fmt=new Intl.NumberFormat('en-US',{maximumFractionDigits:0}).format;
const reduce=window.matchMedia('(prefers-reduced-motion:reduce)');
const cells=[],slots=[];
const colors=['','#ffe29a','#ffb472','#ff8d80','#eea2d9','#b4a5ff','#8cbfff','#75e0d3','#b1e787',
  '#ffdd59','#ffb468','#ff855a','#ff95af','#c5a6ff','#8dcafe','#70dfb5','#b9e975','#ffce36'];
for(let i=0;i<16;i++){
  const slot=document.createElement('div'),t=document.createElement('div');
  slot.className='slot';
  slot.setAttribute('role','gridcell');
  slot.setAttribute('aria-rowindex',1+(i>>2));
  slot.setAttribute('aria-colindex',1+(i&3));
  t.className='tile digits';
  slot.append(t);
  $('board').append(slot);
  cells.push(t);
  slots.push(slot);
}
let seed=0,clock=0,start=0,state='ready',rate=2048,best=Number(preference('best',0))||0;
let snapshot=null,highest=2,autoResume=false,sound=preference('sound','0')==='1',audio;
let readback=false,confettiId=0;

// A same-origin worker handles normal play. In restricted mobile webviews the
// same engine can instead work in short time slices on the main thread.
function startLocal(self) {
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

}
function connect() {
  const channel={};
  const pending=[];
  let ready=false, backend=null, watchdog=0;
  const dispatch=(event)=>{
    if(!ready){
      ready=true;
      clearTimeout(watchdog);
      pending.length=0;
    }
    channel.onmessage(event);
  };
  function local(){
    const bridge={postMessage(data){setTimeout(()=>dispatch({data}),0);}};
    startLocal(bridge);
    backend={postMessage(data){setTimeout(()=>bridge.onmessage({data}),0);}};
  }
  function recover(e){
    if(e)e.preventDefault();
    if(ready){channel.onerror(e||{message:'计算线程停止'});return;}
    clearTimeout(watchdog);
    backend.terminate();
    local();
    for(const m of pending)backend.postMessage(m);
  }
  try{
    backend=new Worker('./solver.js');
    backend.onmessage=dispatch;
    backend.onerror=recover;
    watchdog=setTimeout(recover,4000);
  }catch{local();}
  channel.postMessage=data=>{
    if(!ready)pending.push(data);
    backend.postMessage(data);
  };
  return channel;
}
const cpu=connect();

function send(type,extra){
  cpu.postMessage({type,seed,rate,...extra});
}
function setSound(){
  $('sound').setAttribute('aria-pressed',String(sound));
  $('sound').setAttribute('aria-label',$('sound').title=sound?'关闭音效':'打开音效');
  $('sound').querySelector('use').setAttribute('href',sound?'#i-sound':'#i-mute');
}
function notes(list,base=0.05,duration=0.12){
  if(!sound) return;
  try{
    audio??=new (window.AudioContext||window.webkitAudioContext)();
    if(audio.state==='suspended')audio.resume();
    list.forEach((frequency,i)=>{
      const osc=audio.createOscillator(),vol=audio.createGain(),t=audio.currentTime+i*duration*.75;
      osc.frequency.value=frequency;
      osc.type='sine';
      vol.gain.setValueAtTime(.0001,t);
      vol.gain.exponentialRampToValueAtTime(base,t+.009);
      vol.gain.exponentialRampToValueAtTime(.0001,t+duration);
      osc.connect(vol).connect(audio.destination);
      osc.start(t);osc.stop(t+duration+.01);
    });
  }catch{}
}
$('sound').onclick=()=>{
  sound=!sound;
  remember('sound',sound?1:0);
  setSound();notes([523,784]);
};
function setState(mode){
  state=mode;
  $('stage').dataset.state=mode;
  const run=$('run');
  run.querySelector('span').textContent={ready:'开始',running:'暂停',paused:'继续',done:'再来一局',error:'重试'}[mode];
  run.querySelector('use').setAttribute('href',mode==='running'?'#i-pause':'#i-play');
  $('status').lastElementChild.textContent={ready:'AI 已就绪',running:'AI 自动运行中',paused:'已暂停',done:'已达分数上限',error:'运行失败'}[mode];
  $('scorelabel').textContent=mode==='done'?'挑战成功！':'当前得分';
}
function paint(t,value){
  if(!value){t.textContent='';return;}
  const str=String(value);
  t.textContent=str;
  t.style.setProperty('--c',colors[Math.log2(value)]);
  t.style.setProperty('--fs',[0,13.4,11.5,9.75,7.7,6.2,5.15][str.length]+'cqi');
}
// 慢放时根据两次已确认局面间的实际位移播放动画，合并后的数字只出现一次。
function animateSlide(prev,last){
  const d=(last>>4)&3, [a,b,c]=[[0,4,1],[0,1,4],[3,4,-1],[12,1,-4]][d];
  const merged=new Set(),moved=new Set();
  for(let line=0;line<4;line++){
    let offset=a+b*line,q=0,n=0;
    for(let j=0;j<4;j++){
      const from=offset+j*c,v=prev[from];
      if(!v) continue;
      const equal=q===v;
      const dest=offset+(equal?n-1:n++)*c;
      q=equal?0:v;
      if(equal) merged.add(dest);
      if(from!==dest){
        const tile=cells[from].cloneNode(true);
        const x=slots[dest].offsetLeft-slots[from].offsetLeft,y=slots[dest].offsetTop-slots[from].offsetTop;
        slots[from].append(tile);
        tile.style.zIndex=2;
        tile.animate([{transform:'translate(0,0)'},{transform:'translate('+x+'px,'+y+'px)'}],{duration:83,easing:'ease-out'}).onfinish=()=>tile.remove();
        moved.add(dest);
      }
    }
  }
  for(const dest of moved){
    cells[dest].animate([{opacity:0},{opacity:1}],{duration:1,delay:80,fill:'backwards'});
  }
  for(const dest of merged){
    cells[dest].animate([{transform:'scale(.92)'},{transform:'scale(1.08)'},{transform:'scale(1)'}],{duration:98,delay:82});
  }
  cells[last&15].animate([{transform:'scale(0)'},{transform:'scale(1)'}],{duration:100,delay:80,fill:'backwards',easing:'ease-out'});
}
function elapsed(){
  return clock+(state==='running'?performance.now()-start:0);
}
function updateTime(ms){
  const sec=Math.floor(ms/1000);
  const str=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0');
  const label=state==='done'?str+'.'+String(Math.floor(ms%1000/10)).padStart(2,'0'):str;
  if($('elapsed').textContent!==label)$('elapsed').textContent=label;
  $('elapsed').title=(ms/1000).toFixed(3)+' 秒';
  const speed=ms>0&&snapshot?1000*snapshot.steps/ms:0;
  $('speed').textContent=fmt(speed);
}
function display(s){
  const ended=s.done&&state!=='done';
  if(ended){
    clock=elapsed();
    setState('done');
  }
  const prev=snapshot;
  snapshot=s;
  const slow=prev&&rate===5&&s.steps===prev.steps+1&&state==='running';
  if(slow&&!reduce.matches&&cells[0].animate) animateSlide(prev.board,s.last);
  for(let i=0;i<16;i++){
    if(!prev||prev.board[i]!==s.board[i]) paint(cells[i],s.board[i]);
  }
  $('score').textContent=fmt(s.score);
  $('score').dataset.wide=String(s.score>=100000);
  $('steps').textContent=fmt(s.steps);
  $('undos').textContent=fmt(s.undos);
  $('save').disabled=!s.steps||readback;
  $('review').hidden=!s.steps;
  if(s.score>best) best=s.score;
  $('best').textContent=fmt(best);
  updateTime(elapsed());
  const big=Math.max(...s.board);
  if(ended){
    remember('best',best);
    notes([523,659,784,1047,1319,1568],.08,.19);
    celebrate();
  }else if(big>highest&&big>=256){
    notes([523,784,1047],.045);
    remember('best',best);
  }else if(slow&&s.score>prev.score) notes([392+Math.log2(s.score-prev.score)*32],.028,.07);
  highest=big;
}
function fail(reason){
  clock=elapsed();
  setState('error');
  $('status').lastElementChild.textContent='运行失败，请重试';
  console.error(reason);
}
cpu.onerror=e=>fail(e.message);
cpu.onmessage=({data})=>{
  if(data.error){fail(data.error);return;}
  if(data.reviewError){
    $('audit').textContent='复算失败';
    console.error(data.reviewError);
    return;
  }
  if(data.review){
    if($('history').open&&data.seed===seed)fillReview(data.review);
    return;
  }
  if(data.json){
    readback=false;
    $('save').disabled=!snapshot?.steps;
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([data.json],{type:'application/json'}));
    a.download='auto2048-'+JSON.parse(data.json).seed+'.json';
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    return;
  }
  if(data.seed===seed)display(data);
};
function reset(){
  if(best)remember('best',best);
  cancelAnimationFrame(confettiId);
  $('confetti').width=1;
  $('board').getAnimations?.({subtree:true}).forEach(anim=>anim.finish());
  clock=0;
  highest=2;
  snapshot=null;
  seed=crypto.getRandomValues(new Uint32Array(1))[0]||1;
  setState('ready');
  $('save').disabled=true;
  $('review').hidden=true;
  send('init');
}
function toggle(){
  if(state==='running'){
    clock=elapsed();setState('paused');send('pause');
    notes([523,392]);
    remember('best',best);
  }else{
    if(state==='done'||state==='error') reset();
    setState('running');
    start=performance.now();send('run');
    notes([523,659,784]);
  }
}
$('run').onclick=toggle;
for(const b of document.querySelectorAll('[data-rate]')){
  b.title=+b.dataset.rate?fmt(+b.dataset.rate)+' 步/秒':'不限速';
  b.onclick=()=>{
    rate=+b.dataset.rate;
    for(const option of b.parentElement.children)option.setAttribute('aria-pressed',String(option===b));
    $('limit').textContent=b.title;
    notes([rate===5?392:rate===150?523:rate?659:784],.035);
    send('rate');
  };
}
function modal(dialog){
  autoResume=state==='running';
  if(autoResume)toggle();
  dialog.showModal();
}
$('guide').onclick=()=>modal($('help'));
$('reset').onclick=()=>{
  if(state==='running'||state==='paused')modal($('confirm'));
  else reset();
};
$('fresh').onclick=()=>{
  autoResume=false;
  $('confirm').close();
  reset();
};
for(const dlg of document.querySelectorAll('dialog')){
  dlg.addEventListener('close',()=>{
    if(autoResume&&state==='paused')toggle();
    autoResume=false;
  });
  for(const b of dlg.querySelectorAll('.close')) b.onclick=()=>dlg.close();
}
$('save').onclick=()=>{
  readback=true;
  $('save').disabled=true;
  send('export');
};
document.addEventListener('keydown',e=>{
  if(e.code==='Space'&&!e.repeat&&!e.altKey&&!e.metaKey&&!e.ctrlKey&&!document.querySelector('dialog[open]')){
    if(e.target.matches('button:focus-visible')&&e.target!==$('run'))return;
    e.preventDefault();
    toggle();
  }
});
window.addEventListener('pagehide',()=>remember('best',best));
setInterval(()=>{if(state==='running')updateTime(elapsed());},250);
function celebrate(){
  if(reduce.matches)return;
  const canvas=$('confetti'),c=canvas.getContext('2d');
  const w=canvas.width=innerWidth,h=canvas.height=innerHeight;
  const particles=Array.from({length:118},(_,i)=>({
    x:Math.random()*w,y:-20-Math.random()*h*.8,vx:Math.random()*200-100,vy:180+Math.random()*190,
    rot:Math.random()*7,col:['#ea677a','#fdb52a','#39bcaf','#6288f0','#b499fb'][i%5]}));
  const t0=performance.now();
  function loop(now){
    const t=(now-t0)/1000;
    c.clearRect(0,0,w,h);
    if(t>3.5)return;
    for(const p of particles){
      c.save();c.fillStyle=p.col;
      c.translate(p.x+p.vx*t,p.y+p.vy*t+120*t*t);
      c.rotate(p.rot+t*4);
      c.fillRect(-4,-6,8*Math.cos(7*t+p.rot),13);
      c.restore();
    }
    confettiId=requestAnimationFrame(loop);
  }
  confettiId=requestAnimationFrame(loop);
}
let trace=null;
const historyCells=cells.map(()=>{
  const slot=document.createElement('div'),t=document.createElement('div');
  slot.className='slot';
  t.className='tile digits';
  slot.append(t);$('mini').append(slot);
  return t;
});
function showStep(k){
  if(!trace)return;
  const {actions,boards,retries,scores}=trace;
  k=Math.min(actions.length,Math.max(0,k));
  $('seek').value=k;
  $('prev').disabled=k===0;
  $('next').disabled=k===actions.length;
  const action=actions[k-1];
  for(let j=0;j<16;j++){
    const exp=boards[k*16+j];
    paint(historyCells[j],exp?1<<exp:0);
    historyCells[j].classList.toggle('spawn',k>0&&(action&15)===j);
  }
  $('points').textContent=fmt(scores[k])+' 分';
  $('nowAt').textContent=fmt(k)+' / '+fmt(actions.length)+' 步';
  $('turn').textContent=k?['← 左移','↑ 上移','→ 右移','↓ 下移'][(action>>4)&3]+'　落子 '+(action&64?4:2)+'　+'+fmt(scores[k]-scores[k-1])+' 分':'初始局面';
  $('retry').textContent=k?'本步悔棋 '+fmt(retries[k])+' 次':'';
  for(const b of $('marks').children)b.setAttribute('aria-pressed',String(+b.dataset.at===k&&k>0));
}
function fillReview(data){
  trace=data;
  $('inspector').hidden=false;
  $('audit').textContent='✓ 棋谱复算通过';
  $('seek').max=data.actions.length;
  const entries=data.marks.concat(data.actions.length);
  [...$('marks').children].forEach((b,i)=>{
    const step=entries[i];
    b.dataset.at=step;
    b.disabled=!step;
    b.onclick=()=>showStep(step);
  });
  showStep(data.actions.length);
}
$('seek').oninput=e=>showStep(e.target.valueAsNumber);
$('prev').onclick=()=>showStep($('seek').valueAsNumber-1);
$('next').onclick=()=>showStep($('seek').valueAsNumber+1);
$('history').addEventListener('close',()=>{trace=null;});
$('review').onclick=()=>{
  $('inspector').hidden=true;
  $('audit').textContent='正在逐步复算…';
  modal($('history'));
  send('review');
};
setSound();
reset();
