    // ============================================================================
    // 1E. ACCESS SECURITY (6-Digit PIN, Biometrics, Auto-Lock, Panic Mode, GDPR)
    // ============================================================================
    const SEC_KEY_PREFIX = 'claridad_sec_';
    let appLockPinBuffer = '';
    let isAppLocked = false;
    let lastActivityTs = Date.now();
    let autoLockInterval = null;
    let clipboardClearTimer = null;

    function getSecurityConfig() {
      try {
        const raw = JSON.parse(localStorage.getItem(SEC_KEY_PREFIX + 'cfg') || '{}');
        return {
          pinHash: raw.pinHash || null,
          pinSalt: raw.pinSalt || null,
          biometricEnabled: !!raw.biometricEnabled,
          webauthnCredId: raw.webauthnCredId || null,
          autoLockSeconds: raw.autoLockSeconds !== undefined ? Number(raw.autoLockSeconds) : 60, // 0=immediate, 60=1m, 300=5m, -1=never
          failedAttempts: Number(raw.failedAttempts || 0),
          lockedUntilTs: Number(raw.lockedUntilTs || 0),
          pendingDeletionAt: raw.pendingDeletionAt || null
        };
      } catch (e) {
        return { pinHash: null, pinSalt: null, biometricEnabled: false, webauthnCredId: null, autoLockSeconds: 60, failedAttempts: 0, lockedUntilTs: 0, pendingDeletionAt: null };
      }
    }

    function saveSecurityConfig(patch) {
      const next = { ...getSecurityConfig(), ...patch };
      localStorage.setItem(SEC_KEY_PREFIX + 'cfg', JSON.stringify(next));
      return next;
    }

    /** Generate cryptographically random hex salt */
    function generateRandomSaltHex(byteLen = 16) {
      const bytes = new Uint8Array(byteLen);
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < byteLen; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
    }

    /** Constant-time string comparison to mitigate timing leaks */
    function constantTimeEqual(a, b) {
      const sa = String(a || '');
      const sb = String(b || '');
      if (sa.length !== sb.length) return false;
      let diff = 0;
      for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
      return diff === 0;
    }

    /** Compact pure-JS SHA-256 (FIPS 180-4) for offline/file:// fallback without Web Crypto */
    function pureSHA256Hex(ascii) {
      const rightRotate = (v, a) => (v >>> a) | (v << (32 - a));
      const maxWord = Math.pow(2, 32);
      const words = [];
      const utf8 = unescape(encodeURIComponent(String(ascii || '')));
      const bitLen = utf8.length * 8;
      const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
      const k = [
        0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
        0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
        0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
        0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
        0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
        0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
        0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
        0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
      ];
      const msg = utf8 + '\x80';
      for (let i = 0; i < msg.length; i++) {
        words[i >> 2] = (words[i >> 2] || 0) | (msg.charCodeAt(i) << ((3 - (i % 4)) * 8));
      }
      const paddedLen = (((msg.length + 8) >> 6) + 1) * 16;
      while (words.length < paddedLen) words.push(0);
      words[paddedLen - 2] = Math.floor(bitLen / maxWord);
      words[paddedLen - 1] = bitLen >>> 0;

      const w = new Array(64);
      for (let j = 0; j < words.length; j += 16) {
        let [a, b, c, d, e, f, g, h] = hash;
        for (let i = 0; i < 64; i++) {
          if (i < 16) {
            w[i] = words[j + i] | 0;
          } else {
            const s0 = rightRotate(w[i - 15], 7) ^ rightRotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rightRotate(w[i - 2], 17) ^ rightRotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
          }
          const t1 = (h + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) + ((e & f) ^ (~e & g)) + k[i] + w[i]) | 0;
          const t2 = ((rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
          h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
        }
        hash[0] = (hash[0] + a) | 0; hash[1] = (hash[1] + b) | 0; hash[2] = (hash[2] + c) | 0; hash[3] = (hash[3] + d) | 0;
        hash[4] = (hash[4] + e) | 0; hash[5] = (hash[5] + f) | 0; hash[6] = (hash[6] + g) | 0; hash[7] = (hash[7] + h) | 0;
      }
      return hash.map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
    }

    /** Legacy FNV verifier (read-only compatibility for pre-Phase-1 hashes, never used for new hashes) */
    function legacyFnvHash(secret, salt = 'claridad_v1') {
      const input = `${salt}::${String(secret || '')}`;
      let h1 = 0xdeadbeef ^ input.length, h2 = 0x41c6ce57 ^ input.length;
      for (let i = 0; i < input.length; i++) {
        const ch = input.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      return 'fnv:' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
    }

    /** Cryptographic SHA-256 digest (Web Crypto when available, pure-JS SHA-256 fallback) */
    async function hashSecretSHA256(secret, salt = 'claridad_v1') {
      const input = `${salt}::${String(secret || '')}`;
      try {
        if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
          const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
          return 'sha256:' + Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
      } catch (e) {}
      return 'sha256:' + pureSHA256Hex(input);
    }

    const PIN_PBKDF2_ITERATIONS = 150000;

    /**
     * Hardened KDF for PINs and account secrets:
     * PBKDF2-SHA256 (>=150,000 iterations, random 128-bit salt) via Web Crypto,
     * with iterated pure-JS SHA-256 fallback when Web Crypto is unavailable.
     */
    async function hashSecretPBKDF2(secret, saltHex = null, iterations = PIN_PBKDF2_ITERATIONS) {
      const salt = saltHex || generateRandomSaltHex(16);
      const iter = Math.max(1000, Math.floor(Number(iterations) || PIN_PBKDF2_ITERATIONS));
      try {
        if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
          const enc = new TextEncoder();
          const keyMat = await crypto.subtle.importKey('raw', enc.encode(String(secret || '')), 'PBKDF2', false, ['deriveBits']);
          const bits = await crypto.subtle.deriveBits(
            { name: 'PBKDF2', salt: enc.encode(salt), iterations: iter, hash: 'SHA-256' },
            keyMat,
            256
          );
          const hex = Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
          return `pbkdf2:${iter}:${salt}:${hex}`;
        }
      } catch (e) {}
      // Iterated pure-JS SHA-256 fallback (cryptographic, bounded rounds for non-WebCrypto runtimes)
      const fbIter = Math.min(iter, 2000);
      let acc = `${salt}::${String(secret || '')}`;
      for (let i = 0; i < fbIter; i++) {
        acc = pureSHA256Hex(`${salt}:${i}:${acc}`);
      }
      return `sha256_iter:${fbIter}:${salt}:${acc}`;
    }

    /**
     * Backward-compatible secret verification supporting:
     * pbkdf2:..., sha256_iter:..., legacy sha256:..., legacy fnv:..., and optional legacy plaintext.
     */
    async function verifySecretHash(secret, storedHash, legacySalt = 'claridad_v1', allowPlaintextLegacy = false) {
      const stored = String(storedHash || '');
      const candidate = String(secret || '');
      if (!stored) return false;
      if (stored.startsWith('pbkdf2:')) {
        const parts = stored.split(':');
        if (parts.length !== 4) return false;
        const derived = await hashSecretPBKDF2(candidate, parts[2], Number(parts[1]));
        return constantTimeEqual(derived, stored);
      }
      if (stored.startsWith('sha256_iter:')) {
        const parts = stored.split(':');
        if (parts.length !== 4) return false;
        const fbIter = Math.max(1, Math.min(Number(parts[1]) || 2000, 10000));
        let acc = `${parts[2]}::${candidate}`;
        for (let i = 0; i < fbIter; i++) {
          acc = pureSHA256Hex(`${parts[2]}:${i}:${acc}`);
        }
        return constantTimeEqual(`sha256_iter:${fbIter}:${parts[2]}:${acc}`, stored);
      }
      if (stored.startsWith('sha256:')) {
        const derived = await hashSecretSHA256(candidate, legacySalt);
        return constantTimeEqual(derived, stored);
      }
      if (stored.startsWith('fnv:')) {
        return constantTimeEqual(legacyFnvHash(candidate, legacySalt), stored);
      }
      if (allowPlaintextLegacy) {
        return constantTimeEqual(candidate, stored);
      }
      return false;
    }

    function computePinCooldownMs(failedAttempts) {
      if (failedAttempts >= 7) return 5 * 60 * 1000;  // 5 minutes
      if (failedAttempts >= 5) return 60 * 1000;      // 60 seconds
      if (failedAttempts >= 3) return 15 * 1000;      // 15 seconds
      return 0;
    }

    function isBiometricsSupported() {
      if (typeof window.claridadBiometricAuth === 'function') return true;
      return !!(typeof window !== 'undefined' && window.PublicKeyCredential && navigator.credentials && location.protocol === 'https:');
    }

    async function enrollBiometrics() {
      const sec = getSecurityConfig();
      if (!sec.pinHash) {
        showToast('Primero configura un PIN de 6 dígitos como respaldo');
        openSetupPinModal();
        return;
      }
      // 1. Native iOS Face ID / Touch ID bridge
      if (typeof window.claridadBiometricAuth === 'function') {
        const ok = await window.claridadBiometricAuth('Activar Face ID / Touch ID para Claridad Financiera');
        if (ok) {
          saveSecurityConfig({ biometricEnabled: true });
          logAuditEvent('security_biometric_enabled', 'security', 'Face ID / Touch ID nativo');
          saveLocalState(false);
          renderAllViews();
          showToast('✓ Face ID / Touch ID activado');
        } else {
          showToast('No se pudo verificar la biometría');
        }
        return;
      }
      // 2. WebAuthn platform authenticator on HTTPS
      if (window.PublicKeyCredential && navigator.credentials && location.protocol === 'https:') {
        try {
          const challenge = new Uint8Array(32);
          crypto.getRandomValues(challenge);
          const userIdBytes = new TextEncoder().encode(getOrCreateDeviceId());
          const cred = await navigator.credentials.create({
            publicKey: {
              challenge,
              rp: { name: 'Claridad Financiera', id: location.hostname },
              user: { id: userIdBytes, name: currentLoggedUserName(), displayName: currentLoggedUserName() },
              pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
              authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
              timeout: 45000
            }
          });
          if (cred && cred.rawId) {
            const credIdB64 = btoa(String.fromCharCode(...new Uint8Array(cred.rawId)));
            saveSecurityConfig({ biometricEnabled: true, webauthnCredId: credIdB64 });
            logAuditEvent('security_biometric_enabled', 'security', 'WebAuthn');
            saveLocalState(false);
            renderAllViews();
            showToast('✓ Desbloqueo biométrico WebAuthn activado');
            return;
          }
        } catch (e) {
          showToast('Biometría cancelada o no disponible en este navegador');
          return;
        }
      }
      showToast('La biometría requiere iPhone (.IPA) o navegador HTTPS compatible');
    }

    function disableBiometrics() {
      saveSecurityConfig({ biometricEnabled: false, webauthnCredId: null });
      logAuditEvent('security_biometric_disabled', 'security', '');
      saveLocalState(false);
      renderAllViews();
      showToast('Biometría desactivada');
    }

    async function tryBiometricUnlock() {
      const sec = getSecurityConfig();
      if (!sec.biometricEnabled) return false;
      if (typeof window.claridadBiometricAuth === 'function') {
        const ok = await window.claridadBiometricAuth('Desbloquear Claridad Financiera');
        if (ok) {
          unlockAppSuccess();
          return true;
        }
        return false;
      }
      if (sec.webauthnCredId && window.PublicKeyCredential && navigator.credentials && location.protocol === 'https:') {
        try {
          const challenge = new Uint8Array(32);
          crypto.getRandomValues(challenge);
          const rawId = Uint8Array.from(atob(sec.webauthnCredId), c => c.charCodeAt(0));
          const assertion = await navigator.credentials.get({
            publicKey: {
              challenge,
              allowCredentials: [{ type: 'public-key', id: rawId }],
              userVerification: 'required',
              timeout: 45000
            }
          });
          if (assertion) {
            unlockAppSuccess();
            return true;
          }
        } catch (e) {}
      }
      return false;
    }

    function openSetupPinModal() {
      const sec = getSecurityConfig();
      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between border-b border-outline-variant/25 pb-3">
            <div class="flex items-center gap-2">
              <span class="w-9 h-9 rounded-xl bg-primary/12 text-primary flex items-center justify-center">${ico('lock', 'text-[18px]')}</span>
              <div>
                <h3 class="font-headline-sm text-base font-extrabold text-on-surface">${sec.pinHash ? 'Cambiar PIN de acceso' : 'Configurar PIN de 6 dígitos'}</h3>
                <p class="text-[11px] text-on-surface-variant">Protege tus datos en este dispositivo</p>
              </div>
            </div>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>

          <div class="flex flex-col gap-3">
            <div>
              <label class="text-xs font-bold text-on-surface-variant block mb-1">Nuevo PIN (6 dígitos)</label>
              <input id="sec-pin-1" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]*" placeholder="••••••" class="w-full px-4 py-3 rounded-2xl bg-surface-container-low border border-outline-variant/45 text-center text-xl tracking-[0.5em] font-extrabold text-on-surface"/>
            </div>
            <div>
              <label class="text-xs font-bold text-on-surface-variant block mb-1">Confirmar PIN</label>
              <input id="sec-pin-2" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]*" placeholder="••••••" class="w-full px-4 py-3 rounded-2xl bg-surface-container-low border border-outline-variant/45 text-center text-xl tracking-[0.5em] font-extrabold text-on-surface"/>
            </div>
          </div>

          <button onclick="saveNewAppPin()" class="w-full py-3 rounded-2xl bg-primary text-on-primary font-extrabold text-sm shadow-sm active-scale">
            Guardar PIN de 6 dígitos
          </button>
          ${sec.pinHash ? `
            <button onclick="removeAppPin()" class="w-full py-2.5 rounded-xl bg-tertiary/10 text-tertiary font-bold text-xs active-scale">
              Quitar bloqueo por PIN
            </button>
          ` : ''}
        </div>
      `);
    }

    async function saveNewAppPin() {
      const p1 = ($('#sec-pin-1')?.value || '').trim();
      const p2 = ($('#sec-pin-2')?.value || '').trim();
      if (!/^\d{6}$/.test(p1)) {
        showToast('El PIN debe tener exactamente 6 dígitos numéricos');
        return;
      }
      if (p1 !== p2) {
        showToast('Los dos PIN no coinciden');
        return;
      }
      const salt = generateRandomSaltHex(16);
      const pinHash = await hashSecretPBKDF2(p1, salt);
      saveSecurityConfig({ pinHash, pinSalt: salt, failedAttempts: 0, lockedUntilTs: 0 });
      logAuditEvent('security_pin_set', 'security', 'PIN 6 dígitos configurado (PBKDF2-SHA256)');
      saveLocalState(false);
      closeUniversalModal();
      renderAllViews();
      showToast('🔒 Bloqueo por PIN de 6 dígitos activado ✓');
    }

    function removeAppPin() {
      if (!confirm('¿Desactivar el bloqueo por PIN y biometría en este dispositivo?')) return;
      saveSecurityConfig({ pinHash: null, pinSalt: null, biometricEnabled: false, webauthnCredId: null, failedAttempts: 0, lockedUntilTs: 0 });
      logAuditEvent('security_pin_removed', 'security', '');
      saveLocalState(false);
      closeUniversalModal();
      renderAllViews();
      showToast('Bloqueo por PIN desactivado');
    }

    function updateAutoLockSetting(secondsVal) {
      saveSecurityConfig({ autoLockSeconds: Number(secondsVal) });
      renderAllViews();
      showToast('Tiempo de auto-bloqueo actualizado ✓');
    }

    function lockAppNow(triggerBiometricPrompt = true) {
      const sec = getSecurityConfig();
      if (!sec.pinHash) return;
      isAppLocked = true;
      appLockPinBuffer = '';
      const ov = $('#app-lock-overlay');
      if (ov) {
        ov.classList.remove('hidden');
        ov.classList.add('flex');
      }
      renderAppLockScreen();
      if (triggerBiometricPrompt && sec.biometricEnabled) {
        setTimeout(() => tryBiometricUnlock(), 240);
      }
    }

    function unlockAppSuccess() {
      isAppLocked = false;
      appLockPinBuffer = '';
      lastActivityTs = Date.now();
      saveSecurityConfig({ failedAttempts: 0, lockedUntilTs: 0 });
      const ov = $('#app-lock-overlay');
      if (ov) {
        ov.classList.add('hidden');
        ov.classList.remove('flex');
      }
      haptic('success');
    }

    async function handleLockPadDigit(d) {
      const sec = getSecurityConfig();
      const now = Date.now();
      if (sec.lockedUntilTs && now < sec.lockedUntilTs) {
        renderAppLockScreen();
        return;
      }
      haptic('selection');
      if (d === 'back') {
        appLockPinBuffer = appLockPinBuffer.slice(0, -1);
        renderAppLockScreen();
        return;
      }
      if (appLockPinBuffer.length >= 6) return;
      appLockPinBuffer += String(d);
      renderAppLockScreen();

      if (appLockPinBuffer.length === 6) {
        const ok = await verifySecretHash(appLockPinBuffer, sec.pinHash, sec.pinSalt || 'claridad_v1', false);
        if (ok) {
          // Transparently upgrade legacy sha256:/fnv: local PIN hash to PBKDF2-SHA256
          if (sec.pinHash && !sec.pinHash.startsWith('pbkdf2:') && !sec.pinHash.startsWith('sha256_iter:')) {
            const newSalt = generateRandomSaltHex(16);
            const upgraded = await hashSecretPBKDF2(appLockPinBuffer, newSalt);
            saveSecurityConfig({ pinHash: upgraded, pinSalt: newSalt });
          }
          unlockAppSuccess();
        } else {
          haptic('heavy');
          const fails = (sec.failedAttempts || 0) + 1;
          const coolMs = computePinCooldownMs(fails);
          saveSecurityConfig({
            failedAttempts: fails,
            lockedUntilTs: coolMs > 0 ? (Date.now() + coolMs) : 0
          });
          appLockPinBuffer = '';
          renderAppLockScreen('PIN incorrecto' + (coolMs > 0 ? ` · Espera ${Math.round(coolMs / 1000)}s` : ''));
        }
      }
    }

    function renderAppLockScreen(errorMsg = '') {
      const box = $('#app-lock-card');
      if (!box) return;
      const sec = getSecurityConfig();
      const remainSec = sec.lockedUntilTs > Date.now() ? Math.ceil((sec.lockedUntilTs - Date.now()) / 1000) : 0;

      const dotsHtml = [0, 1, 2, 3, 4, 5].map(i => `
        <span class="w-3.5 h-3.5 rounded-full transition-all ${i < appLockPinBuffer.length ? 'bg-primary scale-110' : 'bg-surface-container-highest border border-outline-variant'}"></span>
      `).join('');

      box.innerHTML = `
        <div class="flex flex-col items-center gap-2 text-center">
          <span class="w-14 h-14 rounded-2xl hero-indigo text-white flex items-center justify-center shadow-lg">
            ${ico('lock', 'text-[26px]')}
          </span>
          <h2 class="font-headline-md text-xl font-extrabold text-on-surface mt-1">Claridad bloqueada</h2>
          <p class="text-xs text-on-surface-variant">${remainSec > 0 ? `Demasiados intentos · Espera ${remainSec}s` : (errorMsg || 'Introduce tu PIN de 6 dígitos')}</p>
        </div>

        <div class="flex items-center justify-center gap-3.5 py-2">${dotsHtml}</div>

        <div class="grid grid-cols-3 gap-2.5 w-full max-w-[260px] mx-auto">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `
            <button onclick="handleLockPadDigit(${n})" ${remainSec > 0 ? 'disabled' : ''} class="h-14 rounded-2xl bg-surface-container-low hover:bg-surface-container text-xl font-extrabold text-on-surface active-scale disabled:opacity-40">${n}</button>
          `).join('')}
          ${sec.biometricEnabled ? `
            <button onclick="tryBiometricUnlock()" class="h-14 rounded-2xl bg-primary/12 text-primary font-extrabold text-xs flex items-center justify-center active-scale" title="Desbloquear con biometría">${ico('verified', 'text-[22px]')}</button>
          ` : `<div></div>`}
          <button onclick="handleLockPadDigit(0)" ${remainSec > 0 ? 'disabled' : ''} class="h-14 rounded-2xl bg-surface-container-low hover:bg-surface-container text-xl font-extrabold text-on-surface active-scale disabled:opacity-40">0</button>
          <button onclick="handleLockPadDigit('back')" class="h-14 rounded-2xl bg-surface-container-low hover:bg-surface-container text-on-surface-variant flex items-center justify-center active-scale" aria-label="Borrar dígito">${ico('arrow_back', 'text-[20px]')}</button>
        </div>
      `;

      if (remainSec > 0) {
        setTimeout(() => { if (isAppLocked) renderAppLockScreen(); }, 1000);
      }
    }

    function initSecurityLifecycle() {
      const sec = getSecurityConfig();
      if (sec.pinHash) {
        lockAppNow(true);
      }

      // Check pending 7-day deletion countdown
      if (sec.pendingDeletionAt && Date.now() >= sec.pendingDeletionAt) {
        executeImmediateTotalWipe(true);
        return;
      }

      const bumpActivity = () => { lastActivityTs = Date.now(); };
      ['pointerdown', 'keydown', 'scroll'].forEach(ev => window.addEventListener(ev, bumpActivity, { passive: true }));

      document.addEventListener('visibilitychange', () => {
        const cur = getSecurityConfig();
        if (!cur.pinHash || cur.autoLockSeconds < 0) return;
        if (document.visibilityState === 'hidden') {
          lastActivityTs = Date.now();
          if (cur.autoLockSeconds === 0) {
            lockAppNow(false);
          }
        } else if (document.visibilityState === 'visible') {
          const elapsedSec = (Date.now() - lastActivityTs) / 1000;
          if (cur.autoLockSeconds === 0 || elapsedSec >= cur.autoLockSeconds) {
            lockAppNow(true);
          }
        }
      });

      clearInterval(autoLockInterval);
      autoLockInterval = setInterval(() => {
        const cur = getSecurityConfig();
        if (!cur.pinHash || isAppLocked || cur.autoLockSeconds <= 0) return;
        if ((Date.now() - lastActivityTs) / 1000 >= cur.autoLockSeconds) {
          lockAppNow(false);
        }
      }, 10000);

      // Panic Mode: Triple-tap on global header immediately hides balances + locks app
      const hdr = document.querySelector('header');
      if (hdr && !hdr.dataset.panicBound) {
        hdr.dataset.panicBound = 'true';
        let tapCount = 0;
        let tapTimer = null;
        hdr.addEventListener('click', (e) => {
          if (e.target.closest('button, a, input, select')) return;
          tapCount++;
          clearTimeout(tapTimer);
          tapTimer = setTimeout(() => { tapCount = 0; }, 550);
          if (tapCount >= 3) {
            tapCount = 0;
            haptic('heavy');
            isPrivacyMode = true;
            localStorage.setItem('claridad_privacy_mode', 'true');
            applyPrivacyModeUI();
            if (getSecurityConfig().pinHash) {
              lockAppNow(false);
            } else {
              showToast('🛡️ Modo pánico: saldos ocultos');
            }
          }
        });
      }
    }

    /** Copy sensitive text (amount / IBAN / phone) and auto-clear clipboard after 60s */
    function copySensitiveToClipboard(text, label = 'Dato') {
      try {
        navigator.clipboard?.writeText(String(text || ''));
        showToast(`${label} copiado ✓ (se limpiará del portapapeles en 60s)`);
        clearTimeout(clipboardClearTimer);
        clipboardClearTimer = setTimeout(() => {
          try { navigator.clipboard?.writeText(''); } catch (e) {}
        }, 60000);
      } catch (e) {
        showToast('No se pudo copiar al portapapeles');
      }
    }

    // ============================================================================
    // 1F. GDPR CONSENTS, PLAIN-LANGUAGE PRIVACY POLICY & 7-DAY TOTAL DELETION
    // ============================================================================
    function toggleConsentSetting(key, checked) {
      if (!S?.settings) return;
      if (!S.settings.consents) S.settings.consents = { cloudSync: !!loggedUserId, notifications: true, analytics: false };
      S.settings.consents[key] = !!checked;
      logAuditEvent('consent_updated', 'privacy', `${key}=${!!checked}`);
      saveLocalState(!!loggedUserId);
      renderAllViews();
      showToast('Preferencia de privacidad guardada ✓');
    }

    function openPrivacyPolicyModal() {
      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between border-b border-outline-variant/25 pb-3">
            <div class="flex items-center gap-2">
              <span class="w-9 h-9 rounded-xl bg-secondary/15 text-secondary flex items-center justify-center">${ico('shield', 'text-[19px]')}</span>
              <div>
                <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Privacidad en lenguaje llano</h3>
                <p class="text-[11px] text-on-surface-variant">Sin letra pequeña ni sorpresas</p>
              </div>
            </div>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>

          <div class="p-4 rounded-2xl bg-secondary/8 border border-secondary/25 flex flex-col gap-1.5 text-xs text-on-surface">
            <p class="font-extrabold text-secondary mb-1">Resumen en 10 puntos:</p>
            <p>1. <strong>100% gratuita</strong>: sin anuncios, sin planes PRO y sin venta de datos.</p>
            <p>2. <strong>Offline-first</strong>: tus datos se guardan primero en tu dispositivo (IndexedDB).</p>
            <p>3. <strong>Modo local real</strong>: si no inicias sesión, tus gastos personales no salen del dispositivo.</p>
            <p>4. <strong>Telemetría desactivada</strong> por defecto; nunca recogemos importes ni comercios.</p>
            <p>5. <strong>Portabilidad total</strong>: exporta todo en CSV, JSON, Excel o informe PDF en 1 toque.</p>
            <p>6. <strong>Borrado real</strong>: puedes solicitar borrado total con 7 días de margen o inmediato.</p>
            <p>7. <strong>Permisos progresivos</strong>: cámara y micrófono solo se usan cuando tú los activas.</p>
            <p>8. <strong>Portapapeles protegido</strong>: los importes copiados se limpian automáticamente a los 60s.</p>
            <p>9. <strong>Bloqueo local</strong>: PIN de 6 dígitos con hash SHA-256 y biometría Face ID / WebAuthn.</p>
            <p>10. <strong>Sin consejo financiero regulado</strong>: las proyecciones son orientativas sobre tus datos.</p>
          </div>

          <button onclick="closeUniversalModal()" class="w-full py-2.5 rounded-xl bg-primary text-on-primary text-xs font-extrabold active-scale">Entendido</button>
        </div>
      `);
    }

    function openTotalDeletionModal() {
      const sec = getSecurityConfig();
      const pendingDate = sec.pendingDeletionAt ? new Date(sec.pendingDeletionAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : null;

      openUniversalModal(`
        <div class="flex flex-col gap-4">
          <div class="flex items-center justify-between border-b border-outline-variant/25 pb-3">
            <div class="flex items-center gap-2">
              <span class="w-9 h-9 rounded-xl bg-tertiary/15 text-tertiary flex items-center justify-center">${ico('warning', 'text-[19px]')}</span>
              <div>
                <h3 class="font-headline-sm text-base font-extrabold text-on-surface">Borrado total de datos</h3>
                <p class="text-[11px] text-on-surface-variant">Irreversible · Tus datos son tuyos</p>
              </div>
            </div>
            <button onclick="closeUniversalModal()" class="w-9 h-9 rounded-full text-on-surface-variant hover:bg-surface-container flex items-center justify-center">${ico('close', 'text-[18px]')}</button>
          </div>

          ${pendingDate ? `
            <div class="p-4 rounded-2xl bg-tertiary/10 border border-tertiary/30 text-xs flex flex-col gap-2">
              <p class="font-extrabold text-tertiary">⏳ Borrado total programado para el ${esc(pendingDate)}</p>
              <p class="text-on-surface-variant">Puedes cancelar la solicitud antes de esa fecha o ejecutar el borrado ahora mismo.</p>
              <div class="grid grid-cols-2 gap-2 pt-1">
                <button onclick="cancelScheduledDeletion()" class="py-2 rounded-xl bg-secondary text-white font-extrabold text-xs">Cancelar borrado</button>
                <button onclick="executeImmediateTotalWipe(false)" class="py-2 rounded-xl bg-tertiary text-white font-extrabold text-xs">Borrar ya mismo</button>
              </div>
            </div>
          ` : `
            <p class="text-xs text-on-surface-variant leading-relaxed">
              Recomendamos descargar antes una copia JSON. Al confirmar, se activará una <strong>cuenta atrás cancelable de 7 días</strong> tras la cual se eliminarán todos tus datos locales (IndexedDB + localStorage) y personales en la nube.
            </p>
            <button onclick="exportBackupJSON()" class="w-full py-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-on-surface text-xs font-bold flex items-center justify-center gap-1.5">
              ${ico('download', 'text-[16px] text-secondary')} Descargar copia JSON antes de borrar
            </button>
            <div>
              <label class="text-[11px] font-extrabold text-tertiary block mb-1">Escribe BORRAR para confirmar</label>
              <input id="delete-confirm-word" type="text" placeholder="BORRAR" class="w-full px-3.5 py-2.5 rounded-xl bg-surface-container-low border border-tertiary/40 text-sm font-extrabold text-on-surface uppercase"/>
            </div>
            <div class="grid grid-cols-2 gap-2">
              <button onclick="scheduleTotalDeletion7Days()" class="py-3 rounded-xl bg-amber-500 text-white text-xs font-extrabold active-scale">Programar (7 días)</button>
              <button onclick="confirmImmediateTotalWipe()" class="py-3 rounded-xl bg-tertiary text-white text-xs font-extrabold active-scale">Borrar ahora</button>
            </div>
          `}
        </div>
      `);
    }

    function scheduleTotalDeletion7Days() {
      const word = ($('#delete-confirm-word')?.value || '').trim().toUpperCase();
      if (word !== 'BORRAR') {
        showToast('Escribe BORRAR para confirmar la solicitud');
        return;
      }
      const deleteAt = Date.now() + (7 * 86400 * 1000);
      saveSecurityConfig({ pendingDeletionAt: deleteAt });
      logAuditEvent('account_deletion_scheduled', 'privacy', new Date(deleteAt).toISOString());
      saveLocalState(false);
      closeUniversalModal();
      renderAllViews();
      showToast('⏳ Borrado total programado en 7 días (cancelable en Yo → Seguridad)');
    }

    function cancelScheduledDeletion() {
      saveSecurityConfig({ pendingDeletionAt: null });
      logAuditEvent('account_deletion_cancelled', 'privacy', '');
      saveLocalState(false);
      closeUniversalModal();
      renderAllViews();
      showToast('✓ Borrado programado cancelado');
    }

    async function confirmImmediateTotalWipe() {
      const word = ($('#delete-confirm-word')?.value || '').trim().toUpperCase();
      if (word !== 'BORRAR') {
        showToast('Escribe BORRAR para confirmar');
        return;
      }
      await executeImmediateTotalWipe(false);
    }

    async function executeImmediateTotalWipe(silent = false) {
      if (loggedUserId && supabaseClient) {
        try { await dbClearAllPersonalMonthlyData(loggedUserId); } catch (e) {}
      }
      await ClaridadDB.wipeAllLocalDatabases();
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('claridad_') || k === LEGACY_LSKEY || k === 'logged_user_id' || k === 'is_admin' || k === 'last_group_id')) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach(k => localStorage.removeItem(k));
      loggedUserId = null;
      isAdmin = false;
      storageMode = 'local';
      S = blankState(0);
      closeUniversalModal();
      renderAllViews();
      if (!silent) showToast('Todos tus datos han sido borrados permanentemente');
    }
