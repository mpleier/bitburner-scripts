/** Diagnostic: where money went since install, stock value, cloud servers, to tasks/money-probe.json. @param {NS} ns */
export async function main(ns){
 const out={at:Date.now()};
 try{out.sources=ns.getMoneySources().sinceInstall;}catch(e){out.e1=String(e);}
 try{let v=0;for(const s of ns.stock.getSymbols()){const [l,,sh]=ns.stock.getPosition(s);v+=l*ns.stock.getBidPrice(s)+sh;}out.stocks=v;}catch(e){out.e2=String(e);}
 try{out.cloud=ns.cloud.getServerNames().map(h=>[h,ns.getServerMaxRam(h)]);}catch(e){out.e3=String(e);}
 ns.write('tasks/money-probe.json',JSON.stringify(out),'w');
}
