import http from 'node:http';
import net from 'node:net';
import {lookup} from 'node:dns/promises';
import {allowedIp,connectTarget} from './policy.mjs';
export function createEgressProxy({resolve=lookup,dial=net.connect}={}){
 const sockets=new Set();
 const server=http.createServer((_req,res)=>{res.writeHead(403,{'Connection':'close'});res.end();});
 server.maxConnections=40;
 server.on('connection',socket=>{sockets.add(socket);socket.on('error',()=>{});socket.once('close',()=>sockets.delete(socket));socket.setTimeout(45000,()=>socket.destroy());});
 server.on('connect',async(req,client,head)=>{
  const host=connectTarget(req.url);
  const deny=()=>{if(!client.destroyed)client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');};
  if(!host||sockets.size>40||head.length>65536){deny();return;}
  try{
   const records=await Promise.race([resolve(host,{all:true,family:4}),new Promise((_,reject)=>{const t=setTimeout(()=>reject(Error('DNS_TIMEOUT')),4000);t.unref();})]);
   if(!Array.isArray(records)||!records.length||records.some(r=>!allowedIp(r.address))||client.destroyed){deny();return;}
   // Pin the actual dial to the verified numeric IP, never resolve the name twice.
   const upstream=dial({host:records[0].address,port:443,family:4});
   let total=0,connected=false;
   const destroy=()=>{upstream.destroy();client.destroy();};
   upstream.setTimeout(45000,destroy);
   upstream.on('error',()=>{if(!connected)deny();else destroy();});
   upstream.on('close',()=>client.destroy());
   client.on('close',()=>upstream.destroy());
   const count=chunk=>{total+=chunk.length;if(total>40*1024*1024)destroy();};
   upstream.on('data',count);client.on('data',count);
   upstream.once('connect',()=>{if(client.destroyed){upstream.destroy();return;}connected=true;client.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)upstream.write(head);client.pipe(upstream);upstream.pipe(client);});
  }catch{deny();}
 });
 server.on('clientError',(_error,socket)=>socket.destroy());
 return {async start(){await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});return 'http://127.0.0.1:'+server.address().port;},close(){for(const socket of sockets)socket.destroy();server.close();}};
}
