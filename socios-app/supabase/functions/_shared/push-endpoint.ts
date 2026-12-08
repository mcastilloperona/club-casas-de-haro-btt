export function validEndpoint(value:string):boolean {
  try {
    const u=new URL(value);
    return u.protocol==='https:' && !u.username && !u.password && !u.port &&
      (['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(u.hostname) || /^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname));
  } catch {return false;}
}
