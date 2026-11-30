/* Continuous texture deformation, not an image slideshow. */
(() => {
  'use strict';
  function mount(host, {state, paused, motionOff, pulse, onReady}) {
    const image = host.querySelector('.hz-butterfly-poster');
    const canvas = host.querySelector('.hz-butterfly-live');
    const ctx = canvas?.getContext('2d', {alpha:true});
    if (!image || !ctx) return {sync(){}};
    const N = 160, C = (N-1)/2;
    canvas.width = canvas.height = N;
    let source, output, map, frame = 0, prev = 0, phase = 0, rate = 1, energy = 0.14, ready = false;
    const speeds = {idle:1, listening:1.25, thinking:1.55, speaking:1.8};
    const energies = {idle:.14, listening:.55, thinking:.7, speaking:.95};
    function init() {
      if (!image.naturalWidth) return;
      const tmp = document.createElement('canvas');
      tmp.width = tmp.height = N;
      const tc = tmp.getContext('2d', {willReadFrequently:true});
      if (!tc) return;
      tc.drawImage(image,14,14,N-28,N-28);
      const bytes = tc.getImageData(0,0,N,N).data;
      source = new Float32Array(bytes.length);
      for(let j=0;j<bytes.length;j+=4){
        const a=bytes[j+3]/255;
        source[j]=bytes[j]*a;source[j+1]=bytes[j+1]*a;source[j+2]=bytes[j+2]*a;source[j+3]=bytes[j+3];
      }
      output=ctx.createImageData(N,N);
      map=new Float32Array(N*N*8);
      for(let y=0;y<N;y++)for(let x=0;x<N;x++){
        const u=(x-C)/C,v=(y-C)/C,r=Math.hypot(u,v),a=Math.atan2(v,u);
        const wing=Math.pow(Math.max(0,Math.abs(Math.sin(2*a))),1.3);
        const w=Math.min(1,r*r*2.5)*(.36+.64*wing);
        const side=u<0?-1:1,upper=v<0?1:-1;
        const k=(y*N+x)*8;
        // Opposing wings flex around the fixed central hinge.
        map[k]=u*C*.18*w; map[k+1]=u*C*.085*w*upper;
        map[k+2]=v*C*.13*w; map[k+3]=u*C*.065*w*side*upper;
        map[k+4]=v*C*.07*w; map[k+5]=u*C*.045*w;
        map[k+6]=Math.cos(a*2+r*5);map[k+7]=Math.sin(a*2+r*5);
      }
      ready=true; draw(); onReady(); sync();
    }
    function draw(){
      const s=Math.sin(phase),c=Math.cos(phase),s2=Math.sin(phase*2),c2=Math.cos(phase*2);
      const flex=.65+energy*.6;
      const p=pulse();
      const dst=output.data;
      for(let y=0;y<N;y++)for(let x=0;x<N;x++){
        const k=(y*N+x)*8,j=(y*N+x)*4;
        const sx=x+flex*(map[k]*s+map[k+1]*c+map[k+4]*s2);
        const sy=y+flex*(map[k+2]*c+map[k+3]*s+map[k+5]*c2);
        if(sx<0||sy<0||sx>=N-1||sy>=N-1){dst[j]=dst[j+1]=dst[j+2]=dst[j+3]=0;continue;}
        const ix=sx|0,iy=sy|0,fx=sx-ix,fy=sy-iy;
        const a=(iy*N+ix)*4,b=a+4,d=a+N*4,e=d+4;
        const w0=(1-fx)*(1-fy),w1=fx*(1-fy),w2=(1-fx)*fy,w3=fx*fy;
        const alpha=source[a+3]*w0+source[b+3]*w1+source[d+3]*w2+source[e+3]*w3;
        dst[j+3]=alpha;
        if(alpha<.5){dst[j]=dst[j+1]=dst[j+2]=0;continue;}
        const shine=1+.12*(map[k+6]*c+map[k+7]*s)+.12*p;
        const gain=255/alpha*shine;
        for(let n=0;n<3;n++)dst[j+n]=(source[a+n]*w0+source[b+n]*w1+source[d+n]*w2+source[e+n]*w3)*gain;
      }
      ctx.putImageData(output,0,0);
    }
    function tick(now){
      frame=0;
      if(paused()||motionOff()) {prev=0;return;}
      const dt=prev?Math.min(.05,(now-prev)/1000):0;prev=now;
      const next=state();
      const smooth=1-Math.exp(-dt*7);
      rate+=( (speeds[next]||1)-rate)*smooth;
      energy+=((energies[next]||.14)-energy)*smooth;
      phase=(phase+dt*4.7*rate)%(Math.PI*2);
      draw();
      frame=requestAnimationFrame(tick);
    }
    function sync(){
      if(!ready)return;
      if(paused()||motionOff()){
        if(frame)cancelAnimationFrame(frame);
        frame=0;prev=0;
        if(motionOff()){phase=0;energy=.14;draw();}
        return;
      }
      if(!frame)frame=requestAnimationFrame(tick);
    }
    const decoded=typeof image.decode==='function'?image.decode():Promise.resolve();
    decoded.then(init).catch(()=>{});
    return {sync};
  }
  window.HafizeButterfly=Object.freeze({mount});
})();
