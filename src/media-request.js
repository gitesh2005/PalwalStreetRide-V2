export async function mediaRequest(url,probe){
 let response=await fetch(url,{method:probe?'HEAD':'GET'});
 if(probe&&(response.status===405||response.status===501))
  response=await fetch(url,{headers:{Range:'bytes=0-0'}});
 if(!response.ok||response.headers.get('content-type')?.includes('text/html'))return null;
 return probe?true:await response.arrayBuffer();
}
