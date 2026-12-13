package com.progen3d.security;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.*;
import java.net.URI;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.spec.*;
import java.util.Arrays;
import org.json.JSONObject;

/** API 26+. Call from a background thread. Only grants local editing. */
public final class ProGenDevice {
    public static final String PAIR_URL="https://progen3d.com/security";
    private static final String PIN="MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAErWe5fLjBAfKuPtKh/Cvr61pN3QJyVQOzaEaZzwbvEQ7mC7LVZ+V9cwdvfFpAEwLZMKs6TMamJdzXRhTqipqRPQ==";
    private final String product,alias;
    private final SharedPreferences prefs;
    private String verifier;

    public ProGenDevice(Context app, String product){
        if(!"android".equals(product)&&!"fit-android".equals(product))throw new IllegalArgumentException();
        this.product=product;
        alias="ProGen3D.v1."+product;
        prefs=app.getSharedPreferences(alias,Context.MODE_PRIVATE);
    }
    private static byte[] bytes(String s){return s.getBytes(StandardCharsets.UTF_8);}
    private static String hex(byte[] a){
        StringBuilder b=new StringBuilder();
        for(byte v:a)b.append(Integer.toHexString((v&255)+256).substring(1));
        return b.toString();
    }
    private static String url(byte[] bytes){return Base64.encodeToString(bytes,Base64.URL_SAFE|Base64.NO_PADDING|Base64.NO_WRAP);}
    private static String challenge(String v)throws Exception{return url(MessageDigest.getInstance("SHA-256").digest(bytes(v)));}
    private KeyStore store()throws Exception{
        KeyStore s=KeyStore.getInstance("AndroidKeyStore");s.load(null);return s;
    }
    private String point()throws Exception{
        byte[] der=store().getCertificate(alias).getPublicKey().getEncoded();
        String result=hex(Arrays.copyOfRange(der,der.length-65,der.length));
        if(!result.startsWith("04"))throw new GeneralSecurityException();
        return result;
    }
    public synchronized String begin()throws Exception{
        if(!store().containsAlias(alias)){
            KeyPairGenerator g=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore");
            g.initialize(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(new ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256).build());
            g.generateKeyPair();
        }
        byte[] random=new byte[48];new SecureRandom().nextBytes(random);verifier=url(random);
        return new JSONObject().put("product",product).put("publicKey",point()).put("challenge",challenge(verifier)).toString();
    }
    // Android providers use ASN.1 ECDSA. Web Crypto uses fixed-width r || s.
    static byte[] raw(byte[] der)throws IOException{
        DataInputStream in=new DataInputStream(new ByteArrayInputStream(der));
        if(in.readUnsignedByte()!=48||in.readUnsignedByte()!=der.length-2)throw new IOException();
        byte[] out=new byte[64];
        for(int i=0;i<2;i++){
            if(in.readUnsignedByte()!=2)throw new IOException();
            int n=in.readUnsignedByte();
            if(n==33){if(in.readUnsignedByte()!=0)throw new IOException();n--;}
            if(n<1||n>32)throw new IOException();
            in.readFully(out,32*(i+1)-n,n);
        }
        if(in.available()!=0)throw new IOException();
        return out;
    }
    static byte[] der(String signature)throws IOException{
        if(!signature.matches("[0-9a-f]{128}"))throw new IOException();
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        out.write(48);out.write(0);
        for(int i=0;i<2;i++){
            byte[] part=new java.math.BigInteger(signature.substring(64*i,64*(i+1)),16).toByteArray();
            out.write(2);out.write(part.length);out.write(part);
        }
        byte[] encoded=out.toByteArray();encoded[1]=(byte)(encoded.length-2);return encoded;
    }
    public synchronized void exchange(String response)throws Exception{
        if(verifier==null||response.length()>2048)throw new IllegalStateException();
        JSONObject a=new JSONObject(response);
        String v=verifier;verifier=null;
        String text=a.getString("account")+"."+a.getString("device")+"."+a.getString("code")+"."+challenge(v);
        Signature proof=Signature.getInstance("SHA256withECDSA");
        proof.initSign((PrivateKey)store().getKey(alias,null));proof.update(bytes(text));
        byte[] request=bytes(a.put("verifier",v).put("proof",hex(raw(proof.sign()))).toString());
        HttpsURLConnection conn=(HttpsURLConnection)URI.create("https://progen3d.com/api/security/devices/exchange").toURL().openConnection();
        try{
            conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(15000);conn.setReadTimeout(15000);
            conn.setDoOutput(true);conn.setRequestMethod("POST");conn.setRequestProperty("Content-Type","application/json");
            try(OutputStream out=conn.getOutputStream()){out.write(request);}
            if(conn.getResponseCode()!=200)throw new IOException("Pairing declined");
            ByteArrayOutputStream buf=new ByteArrayOutputStream();
            try(InputStream in=conn.getInputStream()){
                byte[] block=new byte[1024];int n;
                while((n=in.read(block))!=-1){if(buf.size()+n>8192)throw new IOException();buf.write(block,0,n);}
            }
            String lease=buf.toString("UTF-8");
            JSONObject claim=verify(lease,0);
            if(!claim.getString("account").equals(a.getString("account"))||!claim.getString("device").equals(a.getString("device")))throw new GeneralSecurityException();
            if(!prefs.edit().putString("lease",lease).putLong("seen",System.currentTimeMillis()/1000).commit())throw new IOException();
        }finally{conn.disconnect();}
    }
    private JSONObject verify(String lease,long last)throws Exception{
        JSONObject l=new JSONObject(lease);
        Signature check=Signature.getInstance("SHA256withECDSA");
        check.initVerify(KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.decode(PIN,Base64.DEFAULT))));
        check.update(bytes(l.getString("signed")));
        if(!check.verify(der(l.getString("signature"))))throw new GeneralSecurityException();
        JSONObject c=new JSONObject(l.getString("signed"));
        long now=System.currentTimeMillis()/1000,issued=c.getLong("issued"),end=c.getLong("expires");
        if(c.getInt("version")!=1||!"progen3d.com".equals(c.getString("issuer"))||!product.equals(c.getString("product"))||
            !"local-editor".equals(c.getString("scope"))||!point().equals(c.getString("publicKey"))||
            issued>now+120||last>now+120||end<=now||end<=issued||end-issued>2592000)throw new GeneralSecurityException();
        return c;
    }
    // Invoke at startup and on every network reconnect on a background thread.
    public synchronized boolean checkConnection(){
        if(!mayEdit())return false;
        try{
            JSONObject claim=verify(prefs.getString("lease",""),prefs.getLong("seen",0));
            long time=System.currentTimeMillis()/1000;
            byte[] value=new byte[16];new SecureRandom().nextBytes(value);
            String nonce=hex(value),account=claim.getString("account"),device=claim.getString("device");
            Signature signer=Signature.getInstance("SHA256withECDSA");
            signer.initSign((PrivateKey)store().getKey(alias,null));
            signer.update(bytes("status."+account+"."+device+"."+time+"."+nonce));
            byte[] body=bytes(new JSONObject().put("account",account).put("device",device).put("time",time)
                .put("nonce",nonce).put("proof",hex(raw(signer.sign()))).toString());
            HttpsURLConnection conn=(HttpsURLConnection)URI.create("https://progen3d.com/api/security/devices/status").toURL().openConnection();
            try{
                conn.setInstanceFollowRedirects(false);conn.setConnectTimeout(10000);conn.setReadTimeout(10000);
                conn.setDoOutput(true);conn.setRequestMethod("POST");conn.setRequestProperty("Content-Type","application/json");
                try(OutputStream out=conn.getOutputStream()){out.write(body);}
                int status=conn.getResponseCode();
                if(status==401||status==403){prefs.edit().remove("lease").commit();return false;}
                if(status!=200)return false;
                ByteArrayOutputStream buf=new ByteArrayOutputStream();
                try(InputStream in=conn.getInputStream()){
                    byte[] block=new byte[512];int n;
                    while((n=in.read(block))!=-1){if(buf.size()+n>2048)return false;buf.write(block,0,n);}
                }
                JSONObject answer=new JSONObject(buf.toString("UTF-8"));
                return answer.getBoolean("active")&&nonce.equals(answer.getString("nonce"))&&answer.getLong("expires")>time;
            }finally{conn.disconnect();}
        }catch(IOException unavailable){return mayEdit();}
        catch(Exception failure){return false;}
    }
    public synchronized boolean mayEdit(){
        try{
            verify(prefs.getString("lease",""),prefs.getLong("seen",0));
            return prefs.edit().putLong("seen",System.currentTimeMillis()/1000).commit();
        }catch(Exception e){return false;}
    }
    public synchronized void disconnect()throws Exception{verifier=null;prefs.edit().clear().commit();store().deleteEntry(alias);}
}
