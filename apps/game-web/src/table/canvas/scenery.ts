import { rooftopSky, sageFelt } from './materials';
import { box, line, withLocal as local } from './primitives';

// 从仓库 BombCat-V8.html 的 midnight 迁入，仅绘制离屏静态景物。
type Paint = string | CanvasGradient;
export function paintScenery(C: CanvasRenderingContext2D, style: number, lowFx: boolean) {
    let seed=761;
    function rand(){seed=(seed*16807)%2147483647;return seed/2147483647}
    function grad(g: CanvasGradient,...colors: string[]){colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g}
    function disk(x:number,y:number,r:number,c:Paint){
      C.beginPath();C.arc(x,y,r,0,Math.PI*2);C.fillStyle=c;C.fill();
    }
    function glow(x:number,y:number,r:number,col:string){
      disk(x,y,r,grad(C.createRadialGradient(x,y,0,x,y,r),col,col.slice(0,7)+'00'));
    }
    function poly(points:number[][],fill:string){
      C.beginPath();points.forEach(([x,y],i)=>i?C.lineTo(x!,y!):C.moveTo(x!,y!));C.closePath();C.fillStyle=fill;C.fill();
    }
    const dark=style===1,warm=style===2,ice=style===3;
    if(style===0){
    box(C,0,0,1060,510,0,grad(C.createLinearGradient(0,0,0,225),...rooftopSky));
    glow(435,47,132,'#ffc69470');
    for(let i=0;i<220;i++)disk(rand()*1060,rand()*145,rand()*.95,'#fff7dfae');
    disk(435,46,27,'#fff2bf');
    for(let i=0;i<23;i++)disk(420+rand()*30,31+rand()*30,rand()*4,'#efae712b');
    for(let layer=0;layer<3;layer++){
      const color=['#a25a43','#794434','#522d29'][layer]!;
      for(let x=-15;x<1060;){
        const w=14+rand()*32,y=88+layer*35+rand()*52-31*Math.abs(x-530)/530;
        box(C,x,y,w,220,1,color);
        if(rand()<.32){box(C,x+w*.25,y-6,w*.5,9,1,color);line(C,x+w*.5,y-6,x+w*.5,y-20,color,1.5)}
        for(let j=x+4;j<x+w-4;j+=7)for(let h=y+6;h<y+98;h+=10)
          if(rand()<.42)box(C,j,h,3,5,.5,rand()<.5?'#ffc688bb':'#bb95c778');
        x+=w+2;
      }
    }
    for(let side of [0,1]){
      C.save();if(side){C.translate(1060,0);C.scale(-1,1)}
      const cable=(x:number)=>14+78*Math.sin(x/375*Math.PI);
      for(let x=0;x<375;x++)line(C,x,cable(x),x+1,cable(x+1),'#0a1024',2);
      for(let x=15;x<375;x+=31){
        const y=cable(x)+5;
        line(C,x,y-5,x,y,'#130d26',2);glow(x,y,17,'#ffb34daa');disk(x,y,2.7,'#ffe7a0');
      }
      C.restore();
    }
    }else{
      const sky=dark?['#080816','#261630','#84314e','#bd5542']:warm?['#bc5060','#fe9656','#ffd988','#f18451']:['#071936','#184659','#4588a3','#ceeced'];
      box(C,0,0,1060,510,0,grad(C.createLinearGradient(0,0,0,227),...sky));
      if(ice){
        C.save();C.globalCompositeOperation='screen';
        for(let i=0;i<1060;i+=2){
          const y=69+27*Math.sin(i/101)+16*Math.sin(i/45)+4*Math.sin(i/14),h=65+rand()*45;
          box(C,i,y-h,2,h,0,grad(C.createLinearGradient(i,y-h,i,y),'#665cf100','#5c8afa30','#4affe5aa','#40ffdd00'));
        }C.restore();
      }
      for(let i=0;i<210;i++)disk(rand()*1060,rand()*145,rand()*1.1,warm?'#ffffb385':'#f5ffffbc');
      glow(421,51,132,dark?'#ff426ea8':warm?'#ffed90ed':'#c8ffff6a');
      disk(421,51,dark?38:30,dark?'#ff5461':warm?'#fff6bd':'#f4fcff');
      if(dark){
        for(let i=0;i<45;i++)disk(401+rand()*40,29+rand()*42,rand()*5,'#96134e32');
        for(let [x,y] of [[396,49],[429,33],[457,61],[367,24],[321,38],[645,47]] as const){
          poly([[x-14,y-4],[x-5,y-4],[x,y],[x+6,y-5],[x+15,y-5],[x+6,y],[x,y+6],[x-6,y]],'#180e22');
        }
      }
      for(let j=0;j<3;j++){
        const pts=[[0,260]],color=(dark?['#42213e','#26132e','#100f20']:warm?['#d76644','#9b3b38','#542335']:['#528bb0','#225272','#0b2944'])[j]!;
        for(let i=0;i<=1100;i+=20)pts.push([i,91+j*28+20*Math.sin(i/71+j*2)+rand()*12-20*Math.cos(i/150)]);
        poly([...pts,[1100,260]],color);
      }
      for(let flip of [false,true]){
        C.save();if(flip){C.translate(1060,0);C.scale(-1,1)}
        if(dark){
          for(let [x,y,w] of [[12,108,41],[50,131,56],[89,96,29],[112,126,36],[149,100,23],[177,121,67],[237,91,47],[284,108,34]] as const){
            box(C,x,y,w,150,0,'#100d1f');
            poly([[x-4,y],[x+w*.5,y-w*.94],[x+w+4,y]],'#100d1f');
            for(let i=6;i<w-3;i+=10)for(let h=7;h<63;h+=17)if(rand()>.35)box(C,x+i,y+h,3,9,1,'#ffa558');
          }
        }else if(warm){
          for(let i=0;i<62;i++){
            const x=rand()*320,y=rand()*54-16;
            disk(x,y,7+rand()*17,rand()>.5?'#983335':'#692338');
          }
          for(let [x,y] of [[23,109],[89,146],[183,97],[278,72],[328,39]] as const){
            line(C,x,0,x,y,'#492032',2);glow(x,y,48,'#ffe681d1');
            box(C,x-12,y-17,24,34,12,'#ff602d','#712534',2);
            box(C,x-6,y-15,12,30,6,'#ffcd5b');
            for(let k of [-17,17])line(C,x-8,y+k,x+8,y+k,'#562139',4);
            line(C,x,y+20,x,y+32,'#bf3928',3);
          }
        }else{
          for(let i=0;i<41;i++){
            const x=rand()*350,y=45+rand()*95;
            for(let j=0;j<5;j++){
              const w=7+j*4,top=y+j*14;
              poly([[x-w,top+29],[x,top],[x+w,top+29]],'#092538');
              poly([[x-w*.65,top+18],[x,top],[x+w*.67,top+19],[x,top+13]],'#9bcad4');
            }
          }
          for(let i=0;i<115;i++)disk(rand()*455,rand()*216,rand()*2,'#f6ffffbb');
        }
        C.restore();
      }
    }
    function oval(rx:number,ry:number,fill:Paint|null,stroke:Paint|null,width=1){
      C.beginPath();C.ellipse(530,405,rx,ry,0,0,Math.PI*2);
      if(fill){C.fillStyle=fill;C.fill()}
      if(stroke){C.lineWidth=width;C.strokeStyle=stroke;C.stroke()}
    }
    const brass=dark||ice?grad(C.createLinearGradient(0,0,1060,0),'#545775','#ece3ff','#666b89','#eee8ff','#8b86b4'):grad(C.createLinearGradient(0,0,1060,0),'#956037','#ffdd93','#bd8048','#ffeaba','#ad6738','#ffd486','#85532f');
    oval(638,320,'#130f22','#100f20',8);
    oval(635,317,dark?'#190f24':ice?'#163857':warm?'#8e3724':'#955127',brass,3);
    for(let i=0;i<15;i++)oval(634-i,315-i,null,i%3?'#28132040':'#ea976733',1);
    oval(619,300,'#111b29',brass,4);
    oval(613,294,grad(C.createRadialGradient(530,216,30,530,275,540),...([sageFelt,['#4b2842','#271930','#130f20','#060811'],['#bd6040','#913a2d','#602629','#3e1722'],['#356fa1','#285577','#173651','#111f39']][style]!)),'#5a3830',2);
    C.save();C.clip();
    for(let i=0;i<(lowFx ? 5000 : 55000);i++){
      C.fillStyle=i%2?'#fffbd913':'#04092020'; C.fillRect(rand()*1060,103+rand()*410,1,.65);
    }
    C.restore();
    oval(600,282,null,'#ecc58678',1.5);
    C.setLineDash?.([3,6]);oval(594,276,null,'#f3cf8870',1);C.setLineDash?.([]);
    for(let side of [-1,1]){
      const x=530+side*216;
      local(C,x,226,0,()=>{
        C.scale(.77,.77);
        for(let i=0;i<24;i++)local(C,0,0,i*Math.PI/12,()=>line(C,0,60,0,i%3?65:73,'#e6c17b55',1.6));
        C.beginPath();C.arc(0,0,55,0,Math.PI*2);C.strokeStyle='#edcd8540';C.stroke();
        for(const [u,v] of [[-31,-7],[-13,-25],[13,-25],[31,-7]] as const)disk(u,v,9,'#edd29829');
        disk(0,12,20,'#edd29829');
      });
    }
    box(C,0,284,1060,226,0,grad(C.createLinearGradient(0,284,0,510),'#07142700',warm?'#421728bd':dark?'#100c1fdc':ice?'#08182cce':'#432511b8',warm?'#32121b':dark?'#05050d':ice?'#080f22':'#382014'));
    for(let i=0;i<42;i++)disk(rand()*1060,308+rand()*201,rand()*1.1,'#efca8666');
  }
