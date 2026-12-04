import { mediaRequest } from './media-request.js';

self.onmessage=async({data:{id,url,probe}})=>{
 let value=null;
 try{value=await mediaRequest(url,probe);}catch{}
 self.postMessage({id,value},value instanceof ArrayBuffer?[value]:[]);
};
