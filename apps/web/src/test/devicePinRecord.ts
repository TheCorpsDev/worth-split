const base64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes));

/** Writes a PIN exactly as the versions before the account PIN did, on this device only. */
export async function saveOldDevicePin(userId:string,pin:string,failures=0){
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const iterations=600_000;
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
  const hash=base64(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations},key,256)));
  localStorage.setItem(`worth-split-pin:${userId}`,JSON.stringify({salt:base64(salt),hash,iterations,failures,waitUntil:0}));
}
