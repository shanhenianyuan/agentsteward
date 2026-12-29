// One caller, two balanced banks of callees. All bends stay in the gutters.
export function capacity(w,h){
 const rows=Math.max(1,Math.min(6,Math.floor((h-120)/166)));
 return 1+rows*(w>=940?2:1);
}
export function fan(nodes,edges,wide){
 const count=nodes.length-1, left=wide?Math.floor(count/2):0;
 const children=nodes.map((n,i)=>{
  if(!i)return {...n,x:0,y:0};
  const l=i<=left, row=i-1-(l?0:left), rows=l?left:count-left;
  return {...n,x:l?-396:396,y:(row-(rows-1)/2)*184};
 });
 return {children,edges:edges.map(e=>{
  const n=children[Number(e.targets[0].slice(1))],l=n.x<0;
  const x=l?0:262,end=l?n.x+262:n.x,mid=x+(l?-1:1)*(38+Math.abs(n.y)/12);
  return {...e,sections:[{startPoint:{x,y:78},bendPoints:[{x:mid,y:78},{x:mid,y:n.y+78}],endPoint:{x:end,y:n.y+78}}]};
 })};
}
