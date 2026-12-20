/*!
 * RecipeUpload: upload a cooking video, follow its progress and show the finished recipe.
 * Needs the API of recipe_web/lambda_function.py, so it only works on the hosted page.
 * Usage: RecipeUpload('#try-it');   (load result.js first)
 */
(function (global) {
  'use strict';

  const CSS = `
.up{background:#fff;border:1px solid var(--border);border-radius:20px;padding:22px 24px;box-shadow:0 10px 26px -18px rgba(13,83,175,.35)}
.up form{display:flex;flex-wrap:wrap;gap:14px;align-items:end}
.up label{display:grid;gap:6px;font-size:13px;color:var(--muted);flex:1 1 220px}
.up input{font:15px var(--font-body);color:var(--fg);padding:9px 12px;border:1px solid var(--border);border-radius:12px;background:#fff;min-width:0;width:100%}
.up input:focus-visible{outline:2px solid var(--ring);outline-offset:1px}
.up .btn:disabled{opacity:.55;cursor:default;transform:none}
.up ol{list-style:none;margin:20px 0 0;padding:0;display:grid;gap:8px}
.up li{display:flex;gap:10px;align-items:center;color:var(--muted)}
.up li::before{content:'';flex:none;width:12px;height:12px;border-radius:50%;border:2px solid var(--border)}
.up li.done{color:var(--fg)}
.up li.done::before{background:var(--ok);border-color:var(--ok)}
.up li.now{color:var(--primary);font-weight:600}
.up li.now::before{border-color:var(--primary);border-right-color:transparent;animation:up-spin 1s linear infinite}
.up-msg{margin-top:16px;color:var(--muted);font-size:14px}
.up-msg.bad{color:#b3341a}
.up-out:not(:empty){margin-top:24px}
@keyframes up-spin{to{transform:rotate(1turn)}}
@media(prefers-reduced-motion:reduce){.up li.now::before{animation:none}}`;

  /* One line per folder the pipeline fills, after the upload itself. */
  const LABELS = ['Uploading the video', 'Listening to the cook', 'Finding the moments words miss',
    'Looking at those moments in the video', 'Writing the recipe', 'Recording the audio'];
  const KEY = 'andaaz-video';
  const POLL_MS = 10000;
  const SLOW_MS = 25 * 60 * 1000;

  const api = async (path, options) => {
    const r = await fetch(path, { cache: 'no-store', ...options });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data) throw Object.assign(new Error(data?.error || 'The server did not answer.'), { status: r.status });
    return data;
  };
  const store = {                                  // private windows may refuse storage
    get() { try { return localStorage.getItem(KEY); } catch { return null; } },
    set(v) { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* not remembered */ } },
  };

  function RecipeUpload(target) {
    const host = document.querySelector(target);
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    host.innerHTML = `<div class="up">
      <form>
        <label>Cooking video (.mp4)<input type="file" name="video" accept="video/mp4,.mp4" required></label>
        <button class="btn" type="submit">Make the recipe</button>
      </form>
      <ol hidden>${LABELS.map(l => `<li>${l}</li>`).join('')}</ol>
      <p class="up-msg" role="status">It takes about 10 to 12 minutes. Use demo videos only.</p>
    </div><div class="up-out" id="my-recipe"></div>`;
    const form = host.querySelector('form'), button = form.querySelector('button');
    const list = host.querySelector('ol'), msg = host.querySelector('.up-msg');
    const say = (text, bad) => { msg.textContent = text; msg.classList.toggle('bad', !!bad); };
    const progress = done => {                     // done: how many lines are complete
      list.hidden = false;
      [...list.children].forEach((li, i) => { li.className = i < done ? 'done' : i === done ? 'now' : ''; });
    };

    const send = (link, file) => new Promise((ok, fail) => {
      const data = new FormData();
      Object.entries(link.fields).forEach(([k, v]) => data.append(k, v));
      data.append('file', file);                   // S3 wants the file last
      const x = new XMLHttpRequest();
      x.open('POST', link.url);
      x.upload.onprogress = e => { if (e.lengthComputable) say(`Uploading: ${Math.round(e.loaded / e.total * 100)}%`); };
      x.onload = () => x.status < 300 ? ok() : fail(new Error('S3 refused the video. Please try again.'));
      x.onerror = () => fail(new Error('The upload failed. Check your connection and try again.'));
      x.send(data);
    });

    async function follow(video) {
      button.disabled = true;
      const started = Number(video.split('-')[1]) * 1000;
      for (;;) {
        try {
          const s = await api(`api/status?video=${encodeURIComponent(video)}`);
          progress(1 + s.done.length);
          if (s.finished) {
            const result = await api(`api/result?job=${encodeURIComponent(s.job)}`);
            store.set(null);
            say('Your recipe is ready.');
            await global.RecipeResult('#my-recipe', result);
            host.querySelector('#my-recipe').scrollIntoView({ block: 'start' });
            break;
          }
          if (Date.now() - started > SLOW_MS) {
            store.set(null);
            say('This is taking much longer than usual, so a step has probably failed. Please try again.', true);
            break;
          }
          say('You can leave this page open. It usually takes 10 to 12 minutes.');
        } catch (e) {
          if (e.status === 400) { store.set(null); say(e.message, true); break; }
          say('Could not check the progress. Trying again…');
        }
        await new Promise(r => setTimeout(r, POLL_MS));
      }
      button.disabled = false;
    }

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const file = form.video.files[0];
      if (!/\.mp4$/i.test(file.name)) return say('Please choose an .mp4 video.', true);
      button.disabled = true;
      host.querySelector('#my-recipe').innerHTML = '';
      try {
        say('Starting…');
        const link = await api('api/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ size: file.size }) });
        progress(0);
        await send(link, file);
        store.set(link.video);
        await follow(link.video);
      } catch (err) {
        list.hidden = true;
        say(err.message, true);
        button.disabled = false;
      }
    });

    const waiting = store.get();                   // the page was reloaded during a run
    if (waiting) follow(waiting);
  }

  global.RecipeUpload = RecipeUpload;
})(window);
