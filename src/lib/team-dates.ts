export function teamDates(now=new Date()){
 const today=new Date(now.getTime()+330*60000).toISOString().slice(0,10);
 const before=(days:number)=>new Date(Date.parse(today+'T00:00:00Z')-days*86400000).toISOString().slice(0,10);
 return {today,yesterday:before(1),week:before(6),month:today.slice(0,8)+'01'};
}
