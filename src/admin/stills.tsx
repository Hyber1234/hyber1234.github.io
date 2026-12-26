/**
 * The CMS never plays a video: everywhere one would show, there is a still picture of it.
 * Each video is opened once, off screen and one at a time, just long enough to copy a frame;
 * then it is unloaded again, so nothing keeps downloading or decoding while you edit.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { dbGet, dbPut } from './shots';
import { resolveMedia } from './store';
import { esc, youtubeId } from '../lib/render';
import { I } from './ui';

const done = new Map<string, string>(); // address → picture ('' = couldn't be read)
const pending = new Map<string, Promise<string>>();
let line: Promise<unknown> = Promise.resolve();

function grab(src: string): Promise<Blob | null> {
  return new Promise((res) => {
    const v = document.createElement('video');
    let over = false;
    const end = (pic: Blob | null) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      v.removeAttribute('src'); v.load(); // lets go of the file and the decoder
      res(pic);
    };
    const timer = setTimeout(() => end(null), 15000);
    v.muted = true; v.playsInline = true; v.preload = 'metadata'; // the size and one frame, not the whole file
    v.onerror = () => end(null);
    // a moment in: first frames are often empty or still fading in
    v.onloadedmetadata = () => { v.currentTime = Math.min(1.5, (v.duration || 0) / 3) || 0.01; };
    v.onseeked = () => {
      try {
        const k = Math.min(1, 1440 / v.videoWidth);
        const c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob((b) => end(b), 'image/jpeg', 0.75);
      } catch { end(null); }
    };
    // published files come from GitHub's file server: without this the browser won't hand over the frame
    if (/^https?:/.test(src)) v.crossOrigin = 'anonymous';
    v.src = src;
  });
}
/** a picture of the video at this (resolved) address */
export function still(src: string): Promise<string> {
  if (done.has(src)) return Promise.resolve(done.get(src)!);
  let p = pending.get(src);
  if (!p) {
    // file names are unique per upload, so a picture made once is good for good (kept in this browser)
    const key = src.startsWith('blob:') ? '' : `still|${src.split('/').pop()}`;
    p = (async () => {
      let pic = key ? (await dbGet(key).catch(() => undefined)) ?? null : null;
      if (!pic) {
        const run = line.then(() => grab(src));
        line = run;
        pic = await run;
        if (pic && key) dbPut(key, pic).catch(() => {});
      }
      const url = pic ? URL.createObjectURL(pic) : '';
      done.set(src, url); pending.delete(src);
      return url;
    })();
    pending.set(src, p);
  }
  return p;
}

/** page HTML for a preview: videos without their file (only a poster), video links as a picture */
export function stillHtml(html: string): string {
  return html
    .replace(/<video\b([^>]*)><\/video>/g, (all, attrs: string) => {
      const at = (n: string) => new RegExp(` ${n}="([^"]*)"`).exec(attrs)?.[1] ?? '';
      const src = at('src');
      if (!src) return all;
      const poster = at('poster') || esc(done.get(src.replace(/&amp;/g, '&')) ?? '');
      const rest = attrs.replace(/ (?:src|poster|preload|data-playback)="[^"]*"/g, '').replace(/ (?:autoplay|controls)(?=[ ]|$)/g, '');
      return `<video${rest} preload="none" data-video="${src}"${poster ? ` poster="${poster}"` : ''}></video>`;
    })
    .replace(/<iframe\b[^>]* src="([^"]*)"[^>]* title="Video"><\/iframe>|<iframe src="([^"]*)"[^>]* title="Video"><\/iframe>/g, (_, a?: string, b?: string) => {
      const id = youtubeId((a ?? b ?? '').replace(/&amp;/g, '&').replace('youtube-nocookie', 'youtube'));
      return `<span class="cms-still"${id ? ` style="background-image:url(https://i.ytimg.com/vi/${esc(id)}/hqdefault.jpg)"` : ''}></span>`;
    });
}
/** after such HTML is in place: bring in the pictures that weren't ready yet */
export function fillStills(root: ParentNode) {
  root.querySelectorAll<HTMLVideoElement>('video[data-video]:not([poster])').forEach((v) => {
    still(v.dataset.video!).then((url) => { if (url && v.isConnected) v.poster = url; });
  });
}

/** a video as a picture, for lists and fields */
export function Still({ url, class: cls }: { url: string; class?: string }) {
  const [near, setNear] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const pic = useStill(near || done.has(resolveMedia(url)) ? url : '');
  // in a long list, only the ones you can see are opened
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); setNear(true); } }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return pic ? <img class={cls} src={pic} alt="" draggable={false} /> : <span ref={box} class={`still-wait ${cls ?? ''}`}><I n="play" s={16} /></span>;
}
export function useStill(url: string) {
  const src = url ? resolveMedia(url) : '';
  const [pic, setPic] = useState(done.get(src) ?? '');
  useEffect(() => {
    let on = true;
    setPic(done.get(src) ?? '');
    if (src) still(src).then((u) => { if (on) setPic(u); });
    return () => { on = false; };
  }, [src]);
  return pic;
}
