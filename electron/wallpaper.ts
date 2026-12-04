import { BrowserWindow, dialog, net, protocol } from 'electron';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { mediaName, wallpaperDraftName } from '../core/appearance';

async function directory(data: string) {
  const dir = path.join(data, 'backgrounds');
  await fs.mkdir(dir, { recursive: true });
  if ((await fs.lstat(dir)).isSymbolicLink()) throw new Error('壁纸目录不能是链接');
  return dir;
}
function matches(ext: string, b: Buffer) {
  const head = b.toString('latin1');
  switch (ext) {
    case '.png':
      return head.startsWith('\x89PNG');
    case '.jpg':
    case '.jpeg':
      return head.startsWith('\xff\xd8\xff');
    case '.gif':
      return /^GIF8[79]a/.test(head);
    case '.webp':
      return /^RIFF[\s\S]{4}WEBP/.test(head);
    case '.webm':
      return head.startsWith('\x1a\x45\xdf\xa3');
    case '.avif':
      return head.slice(4, 8) === 'ftyp' && /avi[fs]/.test(head);
    case '.mp4':
      return head.slice(4, 8) === 'ftyp';
    default:
      return false;
  }
}
export async function importWallpaper(data: string, source: string, preview = false) {
  const ext = path.extname(source).toLowerCase();
  const name = (preview ? 'draft-' : 'wall-') + randomUUID().replace(/-/g, '') + ext;
  if (!(preview ? wallpaperDraftName : mediaName).test(name)) throw new Error('文件内容与壁纸格式不符');
  const input = await fs.open(source, 'r');
  try {
    const stat = await input.stat();
    if (!stat.isFile() || stat.size < 12 || stat.size > 256 * 1024 * 1024)
      throw new Error('请选择 256 MB 以内的图片或视频');
    const size = stat.size;
    const header = Buffer.alloc(Math.min(size, 64));
    await input.read(header, 0, header.length, 0);
    if (!matches(ext, header)) throw new Error('文件内容与壁纸格式不符');
    const target = path.join(await directory(data), name);
    const out = await fs.open(target, 'wx');
    try {
      const buffer = Buffer.alloc(256 * 1024);
      let offset = 0;
      while (offset < size) {
        const { bytesRead } = await input.read(buffer, 0, Math.min(size - offset, buffer.length), offset);
        if (!bytesRead) throw new Error('读取壁纸中断');
        let written = 0;
        while (written < bytesRead) {
          const result = await out.write(buffer, written, bytesRead - written, offset + written);
          written += result.bytesWritten;
        }
        offset += bytesRead;
      }
      await out.sync();
    } catch (error) {
      await out.close().catch(() => {});
      await fs.unlink(target).catch(() => {});
      throw error;
    }
    await out.close();
    return name;
  } finally {
    await input.close();
  }
}
export async function chooseWallpaper(data: string, preview: boolean) {
  const options: Electron.OpenDialogOptions = {
    title: '选择本地壁纸',
    properties: ['openFile'],
    filters: [
      { name: '图片与视频', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'mp4', 'webm'] },
    ],
  };
  const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
  return result.canceled ? null : importWallpaper(data, result.filePaths[0], preview);
}
export async function copyWallpaperDraft(data: string, name: string) {
  if (!wallpaperDraftName.test(name)) throw new Error('壁纸预览文件已失效');
  const source = path.join(await directory(data), name);
  const stat = await fs.lstat(source).catch(() => null);
  if (!stat?.isFile()) throw new Error('壁纸预览文件已失效');
  return importWallpaper(data, source);
}
export async function discardWallpaper(data: string, name: string) {
  if (!(mediaName.test(name) || wallpaperDraftName.test(name))) return;
  const target = path.join(await directory(data), name);
  const stat = await fs.lstat(target).catch(() => null);
  if (stat?.isFile()) await fs.unlink(target);
}
export async function registerMedia(data: string) {
  try {
    const dir = await directory(data);
    for (const name of await fs.readdir(dir)) {
      if (!wallpaperDraftName.test(name)) continue;
      const target = path.join(dir, name);
      const stat = await fs.lstat(target).catch(() => null);
      if (stat?.isFile()) await fs.unlink(target).catch(error => console.warn('壁纸预览文件暂未清理', error));
    }
  } catch (error) {
    console.warn('壁纸预览目录暂不可用', error);
  }
  protocol.handle('workbench-media', async (request) => {
    const url = new URL(request.url),
      name = url.pathname.slice(1);
    if (url.host !== 'local' || !(mediaName.test(name) || wallpaperDraftName.test(name)) || !['GET', 'HEAD'].includes(request.method))
      return new Response(null, { status: 403 });
    try {
      const target = path.join(await directory(data), name);
      if (!(await fs.lstat(target)).isFile()) return new Response(null, { status: 404 });
      const range = request.headers.get('range');
      const response = await net.fetch(pathToFileURL(target).href, {
        method: request.method,
        headers: range ? { Range: range } : {},
      });
      const headers = new Headers(response.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(response.body, { status: response.status, headers });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
