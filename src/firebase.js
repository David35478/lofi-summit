// Firebase Authentication (Email/Password) + Firestore Database integration for Lofi's Summit.
// Bound by default to existing Firebase project `lofi-2dc48`
// and Web App ID `1:430003874403:web:2988579183b0a5bec72656`.
// - Works both as ES modules and inside the single-file offline dist/index.html.
// - Never stores passwords in app state or localStorage (handled strictly by Firebase Auth).
// - Uses strict owner-scoped Firestore doc `/saves/{uid}` matching firebase-blueprint.json & firestore.rules.
// - Falls back gracefully to localStorage when offline or signed out.

const FB_CFG_KEY = 'lofi_summit_firebase_cfg_v1';
const FB_AUTO_KEY = 'lofi_summit_firebase_autosync_v1';
const SDK_VER = '11.0.2';

export const DEFAULT_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBwiGTShbgvfR5oei-W8BzTuLjDbdQY2JE',
  appId: '1:430003874403:web:2988579183b0a5bec72656',
  authDomain: 'lofi-2dc48.firebaseapp.com',
  measurementId: 'G-P8TS30Z32M',
  messagingSenderId: '430003874403',
  projectId: 'lofi-2dc48',
  projectNumber: '430003874403',
  storageBucket: 'lofi-2dc48.firebasestorage.app',
  version: '2',
  firestoreDatabaseId: '(default)',
};

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
};

function friendlyAuthError(err) {
  const code = err?.code || '';
  const map = {
    'auth/email-already-in-use': 'That email already has an account. Switch to "Sign In" instead.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/weak-password': 'Password must be at least 6 characters long.',
    'auth/invalid-credential': 'Incorrect email or password. Double-check and try again.',
    'auth/wrong-password': 'Incorrect password. Try again or click "Reset Password".',
    'auth/user-not-found': 'No account found with that email. Switch to "Create Account".',
    'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
    'auth/operation-not-allowed': 'Email/Password sign-in is not enabled yet in Firebase Console → Authentication → Sign-in method.',
    'auth/configuration-not-found': 'Firebase Authentication has not been initialized yet in Firebase Console (lofi-2dc48 → Authentication → Get started → enable Email/Password).',
    'auth/network-request-failed': 'Network error — check your internet connection.',
  };
  return map[code] || (err?.message || String(err));
}

class FirebaseCloudManager {
  constructor() {
    this.sdk = null; // { app, db, auth, fs, au }
    this.config = this.resolveInitialConfig();
    this.autoSync = this.loadAutoSync();
    this.user = null;
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'ready' | 'syncing' | 'error'
    this.lastError = null;
    this.lastAuthError = null;
    this.lastSyncAt = null;
    this.lastCloudUpdatedMs = 0;
    this.lastHandledSignedInUid = null;
    this.initialSyncDone = false;
    this.unsubAuth = null;
    this.unsubDoc = null;
    this.debounceTimer = null;
    this.skipNextRemoteEcho = false;
    this.onChange = null;
    this.onSignedIn = null;
    this.onRemoteSave = null;
  }

  resolveInitialConfig() {
    // Priority: user-saved override -> injected window.LOFI_FIREBASE_CONFIG -> DEFAULT_FIREBASE_CONFIG
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(FB_CFG_KEY) : null;
      if (raw) {
        const cfg = JSON.parse(raw);
        if (cfg && cfg.apiKey && cfg.projectId && cfg.appId) return cfg;
      }
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined' && window.LOFI_FIREBASE_CONFIG?.apiKey && window.LOFI_FIREBASE_CONFIG?.projectId) {
      return window.LOFI_FIREBASE_CONFIG;
    }
    return { ...DEFAULT_FIREBASE_CONFIG };
  }

  loadAutoSync() {
    try {
      const v = typeof window !== 'undefined' ? window.localStorage.getItem(FB_AUTO_KEY) : null;
      return v === null ? true : v === '1'; // Auto-sync ON by default once signed in!
    } catch {
      return true;
    }
  }

  setAutoSync(enabled) {
    this.autoSync = !!enabled;
    try {
      window.localStorage.setItem(FB_AUTO_KEY, this.autoSync ? '1' : '0');
    } catch {
      // ignore
    }
    this.emit();
  }

  validateConfig(rawInput) {
    const parsed = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Config must be a JSON object.');
    }
    if (!parsed.apiKey || !parsed.projectId || !parsed.appId) {
      throw new Error('Config must include "apiKey", "projectId", and "appId".');
    }
    return {
      apiKey: String(parsed.apiKey).trim(),
      authDomain: String(parsed.authDomain || `${parsed.projectId}.firebaseapp.com`).trim(),
      projectId: String(parsed.projectId).trim(),
      storageBucket: parsed.storageBucket ? String(parsed.storageBucket).trim() : '',
      messagingSenderId: parsed.messagingSenderId ? String(parsed.messagingSenderId).trim() : '',
      appId: String(parsed.appId).trim(),
      firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim() || '(default)',
    };
  }

  emit() {
    if (typeof this.onChange === 'function') {
      this.onChange(this.getSnapshot());
    }
  }

  getSnapshot() {
    return {
      configured: !!this.config,
      projectId: this.config?.projectId || null,
      appId: this.config?.appId || null,
      databaseId: this.config?.firestoreDatabaseId || '(default)',
      status: this.status,
      autoSync: this.autoSync,
      user: this.user ? {
        uid: this.user.uid,
        email: this.user.email || null,
        emailVerified: !!this.user.emailVerified,
        isAnonymous: !!this.user.isAnonymous,
      } : null,
      lastError: this.lastError,
      lastAuthError: this.lastAuthError,
      lastSyncAt: this.lastSyncAt,
      lastCloudUpdatedMs: this.lastCloudUpdatedMs,
    };
  }

  buildErrorInfo(error, operationType, path) {
    const u = this.sdk?.auth?.currentUser || null;
    const errInfo = {
      error: error instanceof Error ? error.message : String(error),
      operationType,
      path,
      authInfo: {
        userId: u?.uid || null,
        email: u?.email || null,
        emailVerified: u?.emailVerified ?? null,
        isAnonymous: u?.isAnonymous ?? null,
        tenantId: u?.tenantId || null,
        providerInfo: u?.providerData?.map((p) => ({
          providerId: p.providerId || null,
          email: p.email || null,
        })) || [],
      },
    };
    const json = JSON.stringify(errInfo);
    console.error('Firestore Error: ', json);
    return json;
  }

  handleFirestoreError(error, operationType, path) {
    const json = this.buildErrorInfo(error, operationType, path);
    this.status = 'error';
    this.lastError = json;
    this.emit();
    throw new Error(json);
  }

  async init(configOverride = null) {
    if (configOverride) {
      const clean = this.validateConfig(configOverride);
      this.config = clean;
      try {
        window.localStorage.setItem(FB_CFG_KEY, JSON.stringify(clean));
      } catch {
        // ignore
      }
      await this.tearDownListeners();
      this.sdk = null;
    } else if (!this.config) {
      this.config = this.resolveInitialConfig();
    }

    if (!this.config) {
      this.status = 'disconnected';
      this.emit();
      return false;
    }
    if (this.sdk) return true;

    this.status = 'connecting';
    this.lastError = null;
    this.emit();

    try {
      const [appMod, fsMod, auMod] = await Promise.all([
        import(`https://www.gstatic.com/firebasejs/${SDK_VER}/firebase-app.js`),
        import(`https://www.gstatic.com/firebasejs/${SDK_VER}/firebase-firestore.js`),
        import(`https://www.gstatic.com/firebasejs/${SDK_VER}/firebase-auth.js`),
      ]);

      const appName = `lofi-summit-${this.config.projectId}-${this.config.appId.slice(-6)}`;
      const existing = appMod.getApps().find((a) => a.name === appName);
      const app = existing || appMod.initializeApp(this.config, appName);
      const db = this.config.firestoreDatabaseId && this.config.firestoreDatabaseId !== '(default)'
        ? fsMod.getFirestore(app, this.config.firestoreDatabaseId)
        : fsMod.getFirestore(app);
      const auth = auMod.getAuth(app);

      this.sdk = { app, db, auth, fs: fsMod, au: auMod };

      this.unsubAuth?.();
      this.unsubAuth = auMod.onAuthStateChanged(auth, (user) => {
        this.user = user || null;
        this.unsubDoc?.();
        this.unsubDoc = null;
        if (user) {
          this.status = 'ready';
          this.lastAuthError = null;
          if (this.lastHandledSignedInUid !== user.uid) {
            this.lastHandledSignedInUid = user.uid;
            this.initialSyncDone = false;
            this.attachListener(user.uid);
            if (typeof this.onSignedIn === 'function') {
              this.onSignedIn(user);
            } else {
              this.initialSyncDone = true;
            }
          } else {
            this.attachListener(user.uid);
          }
        } else {
          this.lastHandledSignedInUid = null;
          this.initialSyncDone = false;
          this.status = 'disconnected';
        }
        this.emit();
      });

      this.status = auth.currentUser ? 'ready' : 'disconnected';
      this.emit();
      return true;
    } catch (err) {
      this.status = 'error';
      this.lastError = this.buildErrorInfo(err, OperationType.GET, null);
      this.emit();
      return false;
    }
  }

  markInitialSyncDone() {
    this.initialSyncDone = true;
  }

  attachListener(uid) {
    if (!this.sdk || !uid) return;
    const { db, fs } = this.sdk;
    const path = `saves/${uid}`;
    const ref = fs.doc(db, 'saves', uid);
    this.unsubDoc = fs.onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) return;
        if (snap.metadata?.hasPendingWrites) return;
        if (!this.initialSyncDone) return;
        if (this.skipNextRemoteEcho) {
          this.skipNextRemoteEcho = false;
          return;
        }
        const data = snap.data();
        const remoteMs = data?.updatedAt?.toMillis ? data.updatedAt.toMillis() : 0;
        if (remoteMs && remoteMs > this.lastCloudUpdatedMs) {
          this.lastCloudUpdatedMs = remoteMs;
          this.lastSyncAt = new Date(remoteMs).toISOString();
          if (data?.stateJson && typeof this.onRemoteSave === 'function') {
            this.onRemoteSave(data, remoteMs);
          }
        }
      },
      (err) => {
        const json = this.buildErrorInfo(err, OperationType.GET, path);
        this.status = 'error';
        this.lastError = json;
        this.emit();
      }
    );
  }

  async signUpWithEmail(email, password) {
    const cleanEmail = String(email || '').trim();
    const cleanPass = String(password || '');
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }
    if (cleanPass.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }
    const ok = await this.init();
    if (!ok) throw new Error('Could not initialize Firebase SDK (check internet connection).');
    const { auth, au } = this.sdk;
    this.lastAuthError = null;
    try {
      const cred = await au.createUserWithEmailAndPassword(auth, cleanEmail, cleanPass);
      this.user = cred.user;
      this.status = 'ready';
      // Optional best-effort email verification
      au.sendEmailVerification(cred.user).catch(() => {});
      this.emit();
      return cred.user;
    } catch (err) {
      const msg = friendlyAuthError(err);
      this.lastAuthError = msg;
      this.emit();
      throw new Error(msg);
    }
  }

  async signInWithEmail(email, password) {
    const cleanEmail = String(email || '').trim();
    const cleanPass = String(password || '');
    if (!cleanEmail || !cleanPass) {
      throw new Error('Enter both your email and password.');
    }
    const ok = await this.init();
    if (!ok) throw new Error('Could not initialize Firebase SDK (check internet connection).');
    const { auth, au } = this.sdk;
    this.lastAuthError = null;
    try {
      const cred = await au.signInWithEmailAndPassword(auth, cleanEmail, cleanPass);
      this.user = cred.user;
      this.status = 'ready';
      this.emit();
      return cred.user;
    } catch (err) {
      const msg = friendlyAuthError(err);
      this.lastAuthError = msg;
      this.emit();
      throw new Error(msg);
    }
  }

  async resetPassword(email) {
    const cleanEmail = String(email || '').trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Enter your email address first to reset your password.');
    }
    const ok = await this.init();
    if (!ok) throw new Error('Could not initialize Firebase SDK.');
    const { auth, au } = this.sdk;
    try {
      await au.sendPasswordResetEmail(auth, cleanEmail);
      this.lastAuthError = null;
      this.emit();
      return true;
    } catch (err) {
      const msg = friendlyAuthError(err);
      this.lastAuthError = msg;
      this.emit();
      throw new Error(msg);
    }
  }

  async signOut() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.unsubDoc?.();
    this.unsubDoc = null;
    if (this.sdk?.auth) {
      await this.sdk.au.signOut(this.sdk.auth);
    }
    this.user = null;
    this.status = 'disconnected';
    this.lastCloudUpdatedMs = 0;
    this.lastHandledSignedInUid = null;
    this.initialSyncDone = false;
    this.emit();
  }

  async tearDownListeners() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.unsubDoc?.();
    this.unsubDoc = null;
    this.unsubAuth?.();
    this.unsubAuth = null;
  }

  async resetToDefaultConfig() {
    await this.tearDownListeners();
    try {
      window.localStorage.removeItem(FB_CFG_KEY);
    } catch {
      // ignore
    }
    this.config = { ...DEFAULT_FIREBASE_CONFIG };
    this.sdk = null;
    this.user = null;
    this.status = 'disconnected';
    this.lastError = null;
    this.lastAuthError = null;
    this.lastCloudUpdatedMs = 0;
    this.lastHandledSignedInUid = null;
    this.initialSyncDone = false;
    this.emit();
    await this.init();
  }

  buildSavePayload(state, uid) {
    const stateJson = JSON.stringify(state);
    if (stateJson.length > 250000) {
      throw new Error(`Save payload too large for Firestore rule cap (${stateJson.length} > 250000 bytes).`);
    }
    const { fs } = this.sdk;
    return {
      ownerId: uid,
      heroName: String(state.hero?.name || 'Lofi').slice(0, 60),
      heroLevel: Math.max(1, Math.min(999, Math.round(Number(state.hero?.level) || 1))),
      altitudeMeters: Math.max(0, Math.min(10000, Math.round(Number(state.altitude?.meters) || 1200))),
      totalCompleted: Math.max(0, Math.min(10000000, Math.round(Number(state.statsLog?.totalCompleted) || 0))),
      schemaVersion: 1,
      stateJson,
      updatedAt: fs.serverTimestamp(),
    };
  }

  async pushSave(state) {
    if (!this.sdk) {
      const ok = await this.init();
      if (!ok) throw new Error('Firebase is not initialized yet.');
    }
    const user = this.sdk.auth.currentUser;
    if (!user) throw new Error('Sign in with email and password before saving to Firestore.');
    const path = `saves/${user.uid}`;
    const { db, fs } = this.sdk;
    this.status = 'syncing';
    this.emit();
    try {
      const payload = this.buildSavePayload(state, user.uid);
      this.skipNextRemoteEcho = true;
      await fs.setDoc(fs.doc(db, 'saves', user.uid), payload);
      this.status = 'ready';
      this.lastError = null;
      this.lastCloudUpdatedMs = Date.now();
      this.lastSyncAt = new Date(this.lastCloudUpdatedMs).toISOString();
      this.emit();
      return { ok: true, path, lastSyncAt: this.lastSyncAt };
    } catch (err) {
      this.skipNextRemoteEcho = false;
      this.handleFirestoreError(err, OperationType.WRITE, path);
    }
  }

  async pullSave() {
    if (!this.sdk) {
      const ok = await this.init();
      if (!ok) throw new Error('Firebase is not initialized yet.');
    }
    const user = this.sdk.auth.currentUser;
    if (!user) throw new Error('Sign in with email and password before loading from Firestore.');
    const path = `saves/${user.uid}`;
    const { db, fs } = this.sdk;
    this.status = 'syncing';
    this.emit();
    try {
      const snap = await fs.getDoc(fs.doc(db, 'saves', user.uid));
      this.status = 'ready';
      this.lastError = null;
      if (!snap.exists()) {
        this.emit();
        return { ok: false, empty: true };
      }
      const data = snap.data();
      const parsed = JSON.parse(data.stateJson);
      const updatedMs = data?.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now();
      this.lastCloudUpdatedMs = updatedMs;
      this.lastSyncAt = new Date(updatedMs).toISOString();
      this.emit();
      return { ok: true, state: parsed, meta: data, updatedMs };
    } catch (err) {
      this.handleFirestoreError(err, OperationType.GET, path);
    }
  }

  scheduleAutoPush(state) {
    if (!this.autoSync || !this.sdk?.auth?.currentUser) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.pushSave(state).catch(() => {
        // Error recorded and surfaced via emit()
      });
    }, 1200);
  }
}

export const firebaseCloud = new FirebaseCloudManager();
