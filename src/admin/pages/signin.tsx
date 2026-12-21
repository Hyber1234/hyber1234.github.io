import { useState } from 'preact/hooks';
import { signIn, errText, DEFAULT_REPO } from '../store';
import { I, Btn, Text, Field } from '../ui';

const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new';

export function SignIn() {
  const [token, setToken] = useState('');
  const [show, setShow] = useState(false);
  const [repo, setRepo] = useState(DEFAULT_REPO);
  const [branch, setBranch] = useState('main');
  const [remember, setRemember] = useState(true);
  const [adv, setAdv] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!token.trim()) { setErr('Paste your GitHub access token.'); return; }
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo.trim())) { setErr('Repository must look like owner/name.'); return; }
    setBusy(true); setErr('');
    try {
      await signIn(token.trim(), repo.trim(), branch.trim() || 'main', remember);
      // came from the Lab's Edit button: go straight back to the board
      if (new URLSearchParams(location.search).get('return') === 'lab') { location.assign('/?edit=lab#playground'); return; }
    }
    catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  return (
    <div class="cms-app">
      <div class="signin">
        <a class="signin__back" href="/">← Back to the site</a>
        <form class="signin__card" onSubmit={submit}>
          <div class="row" style={{ alignItems: 'center', flex: 'none', gap: '10px' }}><span class="cms-logo" style={{ flex: 'none' }}>G</span><b style={{ fontSize: '15px' }}>Portfolio CMS</b></div>
          <div class="col" style={{ gap: '6px' }}>
            <h1>Welcome back</h1>
            <span class="muted">{new URLSearchParams(location.search).get('return') === 'lab'
              ? 'Sign in again to edit the Playground — you’ll go straight back to the board.'
              : <>Sign in with a GitHub access token to edit {repo.split('/')[1] ?? 'your site'}.</>}</span>
          </div>
          <Field label="GitHub access token" error={err}>
            <Text value={token} onInput={setToken} icon="key-round" type={show ? 'text' : 'password'} placeholder="github_pat_…" mono bad={!!err} autoFocus
              trail={<button type="button" class="btn btn--ghost btn--sm btn--icon" aria-label={show ? 'Hide token' : 'Show token'} onClick={() => setShow(!show)}><I n={show ? 'eye-off' : 'eye'} s={15} /></button>} />
          </Field>
          {adv && (
            <div class="row">
              <Field label="Repository"><Text value={repo} onInput={setRepo} mono icon="brand-github" /></Field>
              <Field label="Branch"><Text value={branch} onInput={setBranch} mono icon="git-branch" /></Field>
            </div>
          )}
          <div class="row" style={{ alignItems: 'center', flex: 'none' }}>
            <label class="check grow"><input type="checkbox" checked={remember} onChange={(e) => setRemember((e.target as HTMLInputElement).checked)} />Keep me signed in</label>
            <button type="button" class="link-btn" onClick={() => setAdv(!adv)}>{adv ? 'Hide' : 'Repository'} options</button>
          </div>
          <Btn kind="primary" block busy={busy} type="submit" icon={busy ? undefined : 'arrow-right'}>{busy ? 'Checking access…' : 'Sign in'}</Btn>
          <div class="divider">HOW TO GET A TOKEN</div>
          <a class="btn btn--block" href={TOKEN_URL} target="_blank" rel="noopener"><I n="brand-github" s={16} />Create a token on GitHub</a>
          <span class="small faint" style={{ lineHeight: 1.5 }}>Choose “Only select repositories” → {repo}, then Repository permissions → <b style={{ color: '#fff', fontWeight: 600 }}>Contents: Read and write</b> and <b style={{ color: '#fff', fontWeight: 600 }}>Actions: Read-only</b>. The token stays in this browser only.</span>
        </form>
      </div>
    </div>
  );
}
