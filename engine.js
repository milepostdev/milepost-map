// Same logic as ios/Core/RoadEngine.swift. Keep the two in step; tools/parity.sh checks them.
class RoadEngine{
  static ky=68.99;static cell=.25;static kc=53.76;                // kc only sorts roads into search cells
  static kx(lat){return Math.cos(lat*Math.PI/180)*69.172}
  constructor(data){
    this.lines=[];this.grid=new Map();this.ids=new Set();this.last=-1;this.sign=0;this.held=null;this.limit=null;this.nearAt=null;this.head=null;this.word='';this.rails=[];this.gone=new Set();this.maybe=new Set();this.extra={};this.divided=[];this.m=0;
    for(const l of data.lines)this.add(l);
  }
  add(l){
    const li=this.lines.push(l)-1;
    for(let i=0;i<l.p.length-1;i++){
      const a=this.cellOf(l.p[i]),b=this.cellOf(l.p[i+1]);
      for(let x=Math.min(a[0],b[0]);x<=Math.max(a[0],b[0]);x++)for(let y=Math.min(a[1],b[1]);y<=Math.max(a[1],b[1]);y++){
        const k=x*1000003+y;if(!this.grid.has(k))this.grid.set(k,[]);this.grid.get(k).push([li,i]);}}
  }
  // One area of local roads: [id, name, county, [x,y,dx,dy...] in 1e-5 degrees, [mile*1000, name...], [from*1000, to*1000, limit...]]
  addArea(t){
    for(const [id,n,c,f,z,q=[]] of t.lines){
      if(this.ids.has(id))continue;this.ids.add(id);
      let X=f[0],Y=f[1],m=0;const kx=RoadEngine.kx(Y/1e5),p=[[X/1e5,Y/1e5,0]],x=[];
      for(let i=2;i<f.length;i+=2){X+=f[i];Y+=f[i+1];const a=f[i]/1e5*kx,b=f[i+1]/1e5*RoadEngine.ky;m+=Math.sqrt(a*a+b*b);p.push([X/1e5,Y/1e5,m])}
      for(let i=0;i<z.length;i+=2)x.push([z[i]/1000,t.names[z[i+1]]]);
      const s=[];for(let i=0;i<q.length;i+=3)s.push([q[i]/1000,q[i+1]/1000,q[i+2]]);
      this.add({n:t.names[n],k:'l',c:t.names[c],p,x,s});
      this.nearAt=null;
    }
  }
  cellOf(p){return[Math.floor(p[0]*RoadEngine.kc/RoadEngine.cell),Math.floor(p[1]*RoadEngine.ky/RoadEngine.cell)]}
  locate(lat,lon,course,mph){
    let f=this.find(lat,lon,course,mph);
    // The direction of travel stays up when stopped, even if the road changes or is lost.
    if(course!=null&&mph>4)this.word=f?.direction||this.compass(course);
    if(f)f={...f,heading:f.direction||this.word,rail:this.railAt()};
    if(!f||f.limit!=null)return f;
    const n=this.near(lat,lon,mph);return n?{...f,limit:n.v,limitRoad:n.road}:f;
  }
  find(lat,lon,course,mph){
    const ky=RoadEngine.ky,kx=RoadEngine.kx(lat),px=lon*kx,py=lat*ky,c=this.cellOf([lon,lat]);
    const moving=course!=null&&mph>4;if(moving)this.head=course;
    const way=this.head,r=(way||0)*Math.PI/180,hx=Math.sin(r),hy=Math.cos(r);
    let best={score:Infinity,line:-1};
    // Stopped: stay on the road you were driving, so GPS drift cannot switch roads or lose your direction.
    const still=mph<=4&&this.held!=null;
    if(still&&Math.hypot((lon-this.at[0])*kx,(lat-this.at[1])*ky)<.03)return this.held;
    for(let x=c[0]-1;x<=c[0]+1;x++)for(let y=c[1]-1;y<=c[1]+1;y++)for(const [li,i] of this.grid.get(x*1000003+y)||[]){
      if(still&&li!==this.last)continue;
      const l=this.lines[li],a=l.p[i],b=l.p[i+1],ax=a[0]*kx,ay=a[1]*ky,dx=b[0]*kx-ax,dy=b[1]*ky-ay,len=Math.sqrt(dx*dx+dy*dy);
      if(!len)continue;
      const t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(len*len))),ex=ax+t*dx-px,ey=ay+t*dy-py,off=Math.sqrt(ex*ex+ey*ey);
      if(off>.06)continue;
      const along=way!=null?(dx*hx+dy*hy)/len:0;let score=off;
      if(moving)score+=.05*(1-Math.abs(along));
      if(li===this.last)score-=.012;
      if(l.k==='h')score-=.004;
      if(score<best.score)best={score,line:li,m:a[2]+t*(b[2]-a[2]),along};
    }
    if(best.line<0){if(still)return this.held;this.held=null;this.last=-1;this.sign=0;return null}
    const fresh=best.line!==this.last;if(fresh){this.sign=0;this.last=best.line}
    if((moving||fresh)&&Math.abs(best.along)>.3)this.sign=best.along>0?1:-1;
    const l=this.lines[best.line],m=this.m=best.m,ahead=[];let passed='';
    if(this.sign)for(const x of this.sign>0?l.x:[...l.x].reverse()){
      const g=(x[0]-m)*this.sign;if(g>.008)ahead.push({name:x[1],miles:g});else passed=x[1];if(ahead.length===3)break}
    // No direction yet: name the closest cross street either way.
    else{let n=null;for(const x of l.x)if(!n||Math.abs(x[0]-m)<Math.abs(n[0]-m))n=x;if(n)ahead.push({name:n[1],miles:Math.abs(n[0]-m)})}
    const at=q=>(q||[]).find(z=>m>=z[0]&&m<=z[1]);
    const own=at(l.s)?.[2]??null;if(own!=null)this.limit={v:own,lat,lon,road:l.n};
    const f={road:l.n,aka:at(l.a)?.[2]||'',isHighway:l.k==='h',direction:this.dir(l,way),milepost:l.k==='h'?m:null,limit:own,limitRoad:'',county:at(l.cr)?.[2]??l.c,ahead,passed};
    if(moving){this.held=f;this.at=[lon,lat]}
    return f;
  }
  // At 10 mph or less on a road with no listed limit: the road just driven if it is within a quarter mile,
  // otherwise the closest road with a listed limit within two miles. Always says which road the limit belongs to.
  near(lat,lon,mph){
    if(mph>10)return null;
    const kx=RoadEngine.kx(lat),ky=RoadEngine.ky,k=this.limit;
    if(k&&Math.hypot((lon-k.lon)*kx,(lat-k.lat)*ky)<.25)return{v:k.v,road:k.road};
    const c=this.nearAt;if(c&&Math.hypot((lon-c.lon)*kx,(lat-c.lat)*ky)<.02)return c.hit;
    let best=2,hit=null;
    for(const l of this.lines){
      if(!l.s?.length)continue;
      for(let i=0;i<l.p.length-1;i++){
        const a=l.p[i],b=l.p[i+1];
        if(Math.min(a[1],b[1])-lat>.03||lat-Math.max(a[1],b[1])>.03||Math.min(a[0],b[0])-lon>.04||lon-Math.max(a[0],b[0])>.04)continue;
        const ax=(a[0]-lon)*kx,ay=(a[1]-lat)*ky,dx=(b[0]-a[0])*kx,dy=(b[1]-a[1])*ky,q=dx*dx+dy*dy;
        const t=q?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/q)):0,d=Math.sqrt((ax+t*dx)**2+(ay+t*dy)**2);
        if(d<best){const m=a[2]+t*(b[2]-a[2]),z=l.s.find(z=>m>=z[0]&&m<=z[1]);if(z){best=d;hit={v:z[2],road:l.n}}}
      }
    }
    this.nearAt={lat,lon,hit};return hit;
  }
  dir(l,c){
    if(!this.sign)return'';
    if(l.k==='h')return l.d[this.sign>0?0:1];
    return c==null?'':this.compass(c);
  }
  // Guardrail on a highway: the run you are beside or the next one ahead, the one just passed, and those close enough to draw.
  // rails: one list per highway line of [from, to, side going up the miles, side going down, types, id].
  railAt(){
    if(!this.rails.length||this.last<0)return null;
    const all=this.rails[this.last]||[],m=this.m,s=this.sign;       // side roads have only what people add
    const list=[],near=[];let past=null;
    for(const r of all.concat(this.extra[this.last]||[])){
      const side=s?r[s>0?2:3]:'?';if(!side)continue;
      const a=s<0?m-r[1]:r[0]-m,b=s<0?m-r[0]:r[1]-m;                     // miles ahead to its start and its end
      const no=this.gone.has(r[5]);
      if(no||this.maybe.has(r[5])){if(s&&b>=-.2&&a<=(no?.03:.5))near.push({side,from:Math.max(0,a),gone:no,kinds:r[4],id:r[5]});continue}
      if(!s){const d=Math.max(0,a,-b);if(d<=25)list.push({side,from:d,to:d,kinds:r[4],id:r[5],feet:(r[1]-r[0])*5280});continue}
      if(b<0){if(b>-.2&&(!past||b>past.b+.012))past={b,items:[{side,kinds:r[4],id:r[5]}]};else if(past&&Math.abs(b-past.b)<=.012)past.items.push({side,kinds:r[4],id:r[5]});continue}
      if(a<=25)list.push({side,from:Math.max(0,a),to:b,kinds:r[4],id:r[5],feet:(r[1]-r[0])*5280});
    }
    list.sort((x,y)=>x.from-y.from||(x.id<y.id?-1:1));
    near.sort((x,y)=>x.from-y.from||(x.id<y.id?-1:1));
    const n=list[0],items=!n?[]:!s?[n]:[n,...list.slice(1).filter(x=>x.side!==n.side&&(n.from===0?x.from===0:x.from<n.to+.01)).slice(0,1)];
    return{miles:n?n.from:null,items,past:past?past.items:[],ask:near[0]||null,draw:s?list.filter(x=>x.from<6):[]};
  }
  // Sides for both directions of travel, from the side seen now. Across a median the other direction gets none.
  sides(side,m=this.m){
    const split=(this.divided[this.last]||[]).some(z=>m>=z[0]&&m<=z[1]),o=split?'':side==='L'?'R':'L';
    return this.sign>0?[side,o]:[o,side];
  }
  // Compass heading of the road where its miles rise.
  rise(j,m){
    const p=this.lines[j].p;let i=p.findIndex(q=>q[2]>m);if(i<1)i=i<0?p.length-1:1;
    return(Math.atan2((p[i][0]-p[i-1][0])*RoadEngine.kx(p[i][1]),(p[i][1]-p[i-1][1])*RoadEngine.ky)*180/Math.PI+360)%360;
  }
  // Direction words for this road, going up the miles then down, for when nobody has moved yet.
  ways(){
    const l=this.lines[this.last],h=this.rise(this.last,this.m);
    return l.k==='h'?l.d:[this.compass(h),this.compass((h+180)%360)];
  }
  // Someone said which way they are facing.
  face(up){
    const h=this.rise(this.last,this.m);this.sign=up?1:-1;this.head=up?h:(h+180)%360;this.word=this.ways()[up?0:1];this.held=null;
  }
  // Side roads have no mileposts, so an added guardrail is placed by where it is on the map, its length, and the heading its sides were
  // named for (kept in the road name after @). That holds even if road data is rebuilt and the line runs the other way.
  placeSide(a){
    const [n,h]=a.n.split('@'),kx=RoadEngine.kx(a.la),ky=RoadEngine.ky;let best=.15,at=-1,m=0;
    for(let j=this.rails.length;j<this.lines.length;j++){
      const l=this.lines[j];if(l.n!==n&&l.n.slice(0,34)!==n)continue;
      for(let i=1;i<l.p.length;i++){
        const p=l.p[i-1],q=l.p[i],ax=(p[0]-a.lo)*kx,ay=(p[1]-a.la)*ky,dx=(q[0]-p[0])*kx,dy=(q[1]-p[1])*ky,L=dx*dx+dy*dy;if(!L)continue;
        const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/L)),d=Math.hypot(ax+t*dx,ay+t*dy);if(d<best){best=d;at=j;m=p[2]+t*(q[2]-p[2])}
      }
    }
    if(at<0)return null;
    const half=(a.b-a.a)/2,same=Math.cos((this.rise(at,m)-h)*Math.PI/180)>=0;
    return[at,m-half,m+half,same?a.u:a.d,same?a.d:a.u];
  }
  // The highway line an added guardrail belongs to: same name, covers that mile, and closest to where it was marked.
  lineFor(n,m,la,lo){
    let best=.15,at=-1;
    for(let j=0;j<this.rails.length;j++){
      const l=this.lines[j];if(l.n!==n||m<l.p[0][2]-.02||m>l.p[l.p.length-1][2]+.02)continue;
      let i=l.p.findIndex(q=>q[2]>m);if(i<1)i=i<0?l.p.length-1:1;
      const a=l.p[i-1],b=l.p[i],t=Math.max(0,Math.min(1,(m-a[2])/(b[2]-a[2]||1))),d=Math.hypot((a[0]+t*(b[0]-a[0])-lo)*RoadEngine.kx(la),(a[1]+t*(b[1]-a[1])-la)*RoadEngine.ky);
      if(d<best){best=d;at=j}
    }
    return at;
  }
  compass(c){
    return ['Northbound','Eastbound','Southbound','Westbound'][Math.floor((c+45)/90)%4];
  }
  static distance(mi){return mi<.19?Math.max(50,Math.round(mi*5280/50)*50)+' ft':mi<9.95?mi.toFixed(1)+' mi':mi.toFixed(0)+' mi'}
}
if(typeof module!=='undefined')module.exports=RoadEngine;
