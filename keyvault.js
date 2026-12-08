/* KeyVault — encrypt the Groq key with the sync secret (PBKDF2-SHA256 + AES-GCM).
   Nothing here touches the network or localStorage: the caller decides where the blob lives. */
(function () {
  'use strict';
  var ITER = 150000;

  function b64(buf) {
    var b = new Uint8Array(buf), s = '', i;
    for (i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  }
  function unb64(str) {
    var s = atob(String(str || '')), b = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  function ok() { return !!(window.crypto && window.crypto.subtle && window.crypto.getRandomValues); }
  function derive(secret, salt, usage, iter) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: salt, iterations: iter || ITER, hash: 'SHA-256' },
        base, { name: 'AES-GCM', length: 256 }, false, [usage]
      );
    });
  }

  function encrypt(plain, secret) {
    if (!ok()) return Promise.reject({ code: 'nocrypto', text: 'المتصفح مش بيدعم تشفير WebCrypto، فالمفتاح مش هيتزامن.' });
    if (!plain) return Promise.reject({ code: 'empty', text: 'مفيش مفتاح يتشفر.' });
    if (!secret) return Promise.reject({ code: 'nosecret', text: 'مفيش رمز مزامنة، فمش هينفع نشفر المفتاح.' });
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return derive(secret, salt, 'encrypt').then(function (k) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, k, new TextEncoder().encode(plain));
    }).then(function (ct) {
      return { v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
    });
  }

  function decrypt(blob, secret) {
    if (!ok()) return Promise.reject({ code: 'nocrypto', text: 'المتصفح مش بيدعم تشفير WebCrypto.' });
    if (!has(blob)) return Promise.reject({ code: 'noblob', text: 'مفيش نسخة مشفرة من المفتاح.' });
    if (!secret) return Promise.reject({ code: 'nosecret', text: 'مفيش رمز مزامنة على الجهاز ده.' });
    var salt = unb64(blob.salt), iv = unb64(blob.iv), iter = Number(blob.iter) || ITER;
    return derive(secret, salt, 'decrypt', iter).then(function (k) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, k, unb64(blob.ct));
    }).then(function (pt) {
      return new TextDecoder().decode(pt);
    }).catch(function () {
      throw { code: 'wrongsecret', text: 'مش قادر أفك تشفير المفتاح — رمز المزامنة على الجهاز ده مش هو اللي اتشفر بيه.' };
    });
  }

  function has(blob) { return !!(blob && blob.ct && blob.salt && blob.iv); }

  window.KeyVault = { encrypt: encrypt, decrypt: decrypt, has: has, iterations: ITER };
})();
