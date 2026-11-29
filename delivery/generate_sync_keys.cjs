// Build-time only. End users run the bundled Python launcher, never Node.
const crypto=require('node:crypto');
function generate(){
 const roles={};for(const role of ['director','a','b','obs']){
  const pair=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  roles[role]={publicKey:pair.publicKey.export({format:'jwk'}),privateKey:pair.privateKey.export({format:'jwk'})};
 }
 return {version:1,readKey:crypto.randomBytes(32).toString('base64'),roles};
}
if(require.main===module)process.stdout.write(JSON.stringify(generate()));else module.exports=generate;
