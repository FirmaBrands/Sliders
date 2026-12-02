/* Sliders — save templates and results to a private GitHub repository.
   Talks to GitHub's REST API straight from the presenter's phone, using a fine-grained token
   that can only read and write the contents of one repository. */
(() => {
  const { Q, store } = SL;
  const API = Q.get('ghapi') || 'https://api.github.com';
  let cfg = store.get('github', null);

  const b64 = s => {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };
  const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

  async function req(method, path, body, raw = false) {
    const r = await fetch(API + path, {
      method,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (!r.ok) {
      let msg = r.statusText;
      try { msg = (await r.json()).message || msg; } catch {}
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return raw ? r.text() : r.json();
  }
  const cpath = p => `/repos/${cfg.repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}`;

  /** Check the repository and token, then remember them on this phone. */
  async function connect(repo, token) {
    repo = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\.git$/, '').replace(/\/$/, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Enter the repository as owner/name');
    cfg = { repo, token: token.trim() };
    let info;
    try { info = await req('GET', `/repos/${repo}`); }
    catch (e) {
      cfg = null;
      if (e.status === 401) throw new Error('GitHub rejected that token');
      if (e.status === 404) throw new Error("Can't find that repository with this token");
      throw e;
    }
    if (!info.permissions || !info.permissions.push) { cfg = null; throw new Error('This token can read the repository but not write to it'); }
    cfg.branch = info.default_branch || 'main';
    cfg.private = !!info.private;
    store.set('github', cfg);
    return cfg;
  }
  function disconnect() { cfg = null; store.del('github'); }

  /** Read a file. Returns { text, sha } or null if it doesn't exist yet. */
  async function read(path) {
    try {
      const meta = await req('GET', `${cpath(path)}?ref=${encodeURIComponent(cfg.branch)}`);
      const text = meta.content && meta.encoding === 'base64' ? unb64(meta.content)
        : await req('GET', `${cpath(path)}?ref=${encodeURIComponent(cfg.branch)}`, null, true);
      return { text, sha: meta.sha };
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  /** Create or update a file. Pass the sha you read to update; omit it to create. */
  async function write(path, text, message, sha) {
    const body = { message, content: typeof text === 'object' ? text.base64 : b64(text), branch: cfg.branch };
    if (sha) body.sha = sha;
    try {
      const res = await req('PUT', cpath(path), body);
      return { sha: res.content && res.content.sha };
    } catch (e) {
      // A brand-new, empty repository has no branch yet: let GitHub create the first commit on its default.
      if ((e.status === 404 || e.status === 422) && !sha && /branch|empty/i.test(e.message)) {
        delete body.branch;
        const res = await req('PUT', cpath(path), body);
        return { sha: res.content && res.content.sha };
      }
      throw e;
    }
  }

  window.GH = {
    get on() { return !!cfg; },
    get repo() { return cfg && cfg.repo; },
    get isPrivate() { return cfg && cfg.private; },
    connect, disconnect, read, write,
  };
})();
