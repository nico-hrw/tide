package rocks.hrw.tide

import android.os.CancellationSignal
import androidx.credentials.CreatePublicKeyCredentialRequest
import androidx.credentials.CreateCredentialResponse
import androidx.credentials.CreatePublicKeyCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialException
import org.json.JSONObject

/**
 * Passkeys für die WebView: Android-WebView kann WebAuthn nicht selbst. Das Shim (JS) ersetzt
 * navigator.credentials.create/get für publicKey-Anfragen und reicht sie an den Credential Manager.
 * Die PRF-Erweiterung (Tresor-Schlüssel) wird durchgereicht, sofern der Anbieter sie unterstützt.
 */
class Passkeys(private val host: MainActivity) {
    private val manager by lazy { CredentialManager.create(host) }

    fun create(reqId: Int, requestJson: String) {
        val req = CreatePublicKeyCredentialRequest(requestJson)
        manager.createCredentialAsync(
            host, req, CancellationSignal(), host.mainExecutor,
            object : CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException> {
                override fun onResult(result: CreateCredentialResponse) {
                    if (result is CreatePublicKeyCredentialResponse) host.credReply(reqId, true, result.registrationResponseJson)
                    else host.credReply(reqId, false, "unsupported response")
                }
                override fun onError(e: CreateCredentialException) =
                    host.credReply(reqId, false, "${e.type}: ${e.errorMessage ?: ""}")
            },
        )
    }

    fun get(reqId: Int, requestJson: String) {
        val req = GetCredentialRequest(listOf(GetPublicKeyCredentialOption(requestJson)))
        manager.getCredentialAsync(
            host, req, CancellationSignal(), host.mainExecutor,
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(result: GetCredentialResponse) {
                    val c = result.credential
                    if (c is PublicKeyCredential) host.credReply(reqId, true, c.authenticationResponseJson)
                    else host.credReply(reqId, false, "unsupported credential type")
                }
                override fun onError(e: GetCredentialException) =
                    host.credReply(reqId, false, "${e.type}: ${e.errorMessage ?: ""}")
            },
        )
    }

    companion object {
        fun quote(s: String): String = JSONObject.quote(s)

        /** Wird nur ins Hauptframe injiziert (nach dem Bridge-Wrapper). */
        const val SHIM = """(function(){
if(window.__tidePk||!window._TideNative||!window.TideAndroid||!window.TideAndroid.credential)return;
window.__tidePk=1;
var pend={},seq=0,cred=window.TideAndroid.credential;
function b2u(buf){var b=buf instanceof ArrayBuffer?new Uint8Array(buf):new Uint8Array(buf.buffer,buf.byteOffset,buf.byteLength),s='';
for(var i=0;i<b.length;i++)s+=String.fromCharCode(b[i]);return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function u2b(s){s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';var r=atob(s),o=new Uint8Array(r.length);
for(var i=0;i<r.length;i++)o[i]=r.charCodeAt(i);return o.buffer}
function isBuf(v){return v instanceof ArrayBuffer||ArrayBuffer.isView(v)}
function enc(v){if(isBuf(v))return b2u(v);if(Array.isArray(v))return v.map(enc);
if(v&&typeof v==='object'){var o={};for(var k in v)if(v[k]!==undefined)o[k]=enc(v[k]);return o}return v}
function dec(v){if(Array.isArray(v))return v.map(dec);
if(v&&typeof v==='object'){var o={};for(var k in v)o[k]=(k==='first'||k==='second')&&typeof v[k]==='string'?u2b(v[k]):dec(v[k]);return o}return v}
function fail(msg){var c=/CANCEL|INTERRUPTED/i.test(msg);
return new DOMException(c?'The operation was cancelled.':msg,c?'NotAllowedError':'NotSupportedError')}
window.__tideCred=function(id,ok,payload){var p=pend[id];delete pend[id];if(!p)return;
if(!ok){p.rej(fail(String(payload)));return}p.res(JSON.parse(payload))};
function call(kind,json){return new Promise(function(res,rej){var id=++seq;pend[id]={res:res,rej:rej};cred(kind,id,JSON.stringify(json))})}
function build(r,create){var resp=r.response,ext=dec(r.clientExtensionResults||{});
var out={id:r.id,rawId:u2b(r.rawId),type:'public-key',authenticatorAttachment:r.authenticatorAttachment||'platform',
getClientExtensionResults:function(){return ext},toJSON:function(){return r}};
var rs={clientDataJSON:u2b(resp.clientDataJSON)};
if(create){rs.attestationObject=u2b(resp.attestationObject);rs.getTransports=function(){return resp.transports||[]}}
else{rs.authenticatorData=u2b(resp.authenticatorData);rs.signature=u2b(resp.signature);
rs.userHandle=resp.userHandle?u2b(resp.userHandle):null}
out.response=rs;return out}
var orig=navigator.credentials,wrap={
create:function(o){if(!o||!o.publicKey)return orig&&orig.create?orig.create(o):Promise.reject(fail('unsupported'));
var p=enc(o.publicKey);if(p.rp&&!p.rp.id)p.rp.id=location.hostname;
return call('create',p).then(function(r){return build(r,true)})},
get:function(o){if(!o||!o.publicKey)return orig&&orig.get?orig.get(o):Promise.reject(fail('unsupported'));
var p=enc(o.publicKey);if(!p.rpId)p.rpId=location.hostname;
return call('get',p).then(function(r){return build(r,false)})},
store:function(c){return orig&&orig.store?orig.store(c):Promise.resolve(c)},
preventSilentAccess:function(){return Promise.resolve()}};
try{Object.defineProperty(navigator,'credentials',{value:wrap,configurable:true})}catch(e){}
if(typeof window.PublicKeyCredential!=='function'){
window.PublicKeyCredential=function(){};}
window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable=function(){return Promise.resolve(true)};
window.PublicKeyCredential.isConditionalMediationAvailable=function(){return Promise.resolve(false)};
window.dispatchEvent(new Event('tide-passkey-ready'));
})();"""
    }
}
