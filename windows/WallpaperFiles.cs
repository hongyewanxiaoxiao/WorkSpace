using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Workbench
{
    internal static class WallpaperFiles
    {
        internal const string Host = "userdata.workbench.invalid";
        private static readonly Regex Name = new Regex(@"^wall-[a-f0-9]{32}\.(?:jpe?g|png|gif|webp|avif|mp4|webm)\z", RegexOptions.CultureInvariant);
        private static readonly Regex DraftName = new Regex(@"^draft-[a-f0-9]{32}\.(?:jpe?g|png|gif|webp|avif|mp4|webm)\z", RegexOptions.CultureInvariant);
        private const long SizeLimit = 256L * 1024 * 1024;

        internal static string DirectoryPath(string data)
        {
            var folder = Directory.CreateDirectory(Path.Combine(data, "backgrounds"));
            if ((folder.Attributes & FileAttributes.ReparsePoint) != 0) throw new IOException("壁纸目录不能是链接。");
            return folder.FullName;
        }

        internal static bool IsReadable(string data, string name)
        {
            if (name == null || !(ValidName(name) || DraftName.IsMatch(name))) return false;
            try
            {
                var folder = new DirectoryInfo(Path.Combine(data, "backgrounds"));
                if (!folder.Exists || (folder.Attributes & FileAttributes.ReparsePoint) != 0) return false;
                var info = new FileInfo(Path.Combine(folder.FullName, name));
                return info.Exists && (info.Attributes & FileAttributes.ReparsePoint) == 0;
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }

        internal static void Discard(string data, string name)
        {
            if (IsReadable(data, name)) File.Delete(Path.Combine(DirectoryPath(data), name));
        }

        internal static void ClearDrafts(string data)
        {
            foreach (var path in Directory.EnumerateFiles(DirectoryPath(data), "draft-*"))
            {
                string name = Path.GetFileName(path);
                if (!DraftName.IsMatch(name)) continue;
                try { Discard(data, name); }
                catch (IOException error) { System.Diagnostics.Trace.TraceWarning(error.Message); }
                catch (UnauthorizedAccessException error) { System.Diagnostics.Trace.TraceWarning(error.Message); }
            }
        }

        internal static string CopyDraft(string data, string name)
        {
            if (!DraftName.IsMatch(name) || !IsReadable(data, name)) throw new IOException("壁纸预览文件已失效。");
            return Import(data, Path.Combine(DirectoryPath(data), name), false);
        }

        private static bool Matches(string ext, byte[] b)
        {
            string head = Encoding.ASCII.GetString(b);
            switch (ext)
            {
                case ".png": return b[0] == 137 && head.Substring(1,3) == "PNG";
                case ".jpg": case ".jpeg": return b[0] == 255 && b[1] == 216 && b[2] == 255;
                case ".gif": return head.StartsWith("GIF87a") || head.StartsWith("GIF89a");
                case ".webp": return head.StartsWith("RIFF") && head.Substring(8,4) == "WEBP";
                case ".webm": return b[0] == 26 && b[1] == 69 && b[2] == 223 && b[3] == 163;
                case ".avif": return head.Substring(4,4) == "ftyp" && (head.Contains("avif") || head.Contains("avis"));
                case ".mp4": return head.Substring(4,4) == "ftyp";
                default: return false;
            }
        }

        internal static bool ValidName(string name) { return name != null && Name.IsMatch(name); }

        internal static void CheckMedia(Stream input, string ext)
        {
            if (input.Length < 12 || input.Length > SizeLimit) throw new InvalidDataException("请选择 256 MB 以内的图片或视频。");
            using (var reader = new BinaryReader(input, Encoding.UTF8, true))
                if (!Matches(ext, reader.ReadBytes(64))) throw new InvalidDataException("文件内容与壁纸格式不符。");
            input.Position = 0;
        }

        internal static string Import(string data, string source, bool preview)
        {
            string ext = Path.GetExtension(source).ToLowerInvariant();
            string name = (preview ? "draft-" : "wall-") + Guid.NewGuid().ToString("N") + ext;
            if (!(preview ? DraftName.IsMatch(name) : ValidName(name)))
                throw new InvalidDataException("文件内容与壁纸格式不符。");
            using (var input = File.OpenRead(source))
            {
                CheckMedia(input, ext);
                string target = Path.Combine(DirectoryPath(data), name);
                try
                {
                    using (var output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    {
                        var buffer = new byte[65536];
                        long total = 0;
                        int count;
                        while ((count = input.Read(buffer, 0, buffer.Length)) != 0)
                        {
                            total += count;
                            if (total > SizeLimit) throw new InvalidDataException("请选择 256 MB 以内的图片或视频。");
                            output.Write(buffer, 0, count);
                        }
                        output.Flush(true);
                    }
                }
                catch
                {
                    try { if (File.Exists(target)) File.Delete(target); }
                    catch (IOException) { }
                    catch (UnauthorizedAccessException) { }
                    throw;
                }
                return name;
            }
        }
    }
}
