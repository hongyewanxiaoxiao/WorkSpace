using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace Workbench
{
    internal static class BackupArchive
    {
        internal sealed class Manifest
        {
            public int version { get; set; }
            public string databaseSha256 { get; set; }
            public string media { get; set; }
            public string mediaSha256 { get; set; }
        }

        internal sealed class Installed
        {
            public string name { get; set; }
            public bool created { get; set; }
        }

        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        internal const long DbLimit = 1024L * 1024 * 1024;
        private const string DatabaseName = "workbench.db";
        private const string Metadata = "manifest.json";
        private const long MediaLimit = 256L * 1024 * 1024;

        internal static void ReplaceAtomic(string temporary, string target)
        {
            const int replaceExisting = 1;
            const int writeThrough = 8;
            if (!MoveFileEx(temporary, target, replaceExisting | writeThrough))
                throw new Win32Exception(Marshal.GetLastWin32Error());
        }

        internal static void DeleteQuietly(string path)
        {
            if (String.IsNullOrEmpty(path)) return;
            try { if (File.Exists(path)) File.Delete(path); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool MoveFileEx(string existingFile, string newFile, int flags);

        internal static string TempDirectory()
        {
            return Directory.CreateDirectory(Path.Combine(Path.GetTempPath(),"workbench-archive-"+Guid.NewGuid().ToString("N"))).FullName;
        }

        internal static void Clean(string stage)
        {
            if (stage == null || !Directory.Exists(stage)) return;
            foreach (string name in new[] { DatabaseName, "wallpaper", Metadata })
                DeleteQuietly(Path.Combine(stage, name));
            Directory.Delete(stage);
        }

        private static string CopyHash(Stream source, Stream target, long limit)
        {
            var buffer = new byte[65536];
            using (var sha = SHA256.Create())
            {
                long total = 0; int count;
                while ((count = source.Read(buffer,0,buffer.Length)) != 0)
                {
                    total += count;
                    if (total > limit) throw new IOException("备份文件超出格式容量。");
                    target.Write(buffer,0,count);
                    sha.TransformBlock(buffer,0,count,buffer,0);
                }
                sha.TransformFinalBlock(buffer,0,0);
                return BitConverter.ToString(sha.Hash).Replace("-","").ToLowerInvariant();
            }
        }

        private static string AddFile(ZipArchive zip,string name,Stream source,long limit,CompressionLevel compression)
        {
            using (var output = zip.CreateEntry(name,compression).Open()) return CopyHash(source,output,limit);
        }

        internal static void Write(string target,Stream database,string dataDirectory,string wallpaper)
        {
            if (!target.EndsWith(".workbench.zip",StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("完整备份文件需使用 .workbench.zip 扩展名。");
            var temp = target+".tmp-"+Guid.NewGuid().ToString("N");
            try
            {
                using (var file = new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                {
                    using (var zip = new ZipArchive(file,ZipArchiveMode.Create,true))
                    {
                        var manifest = new Manifest { version=1, media=wallpaper };
                        manifest.databaseSha256 = AddFile(zip,DatabaseName,database,DbLimit,CompressionLevel.Optimal);
                        if (wallpaper != null)
                        {
                            if (!WallpaperFiles.ValidName(wallpaper) || !WallpaperFiles.IsReadable(dataDirectory, wallpaper))
                                throw new IOException("当前自定义壁纸缺失，无法完成整包备份。");
                            using (var input = File.OpenRead(Path.Combine(WallpaperFiles.DirectoryPath(dataDirectory),wallpaper)))
                                manifest.mediaSha256=AddFile(zip,"backgrounds/"+wallpaper,input,MediaLimit,CompressionLevel.NoCompression);
                        }
                        using (var writer = new StreamWriter(zip.CreateEntry(Metadata).Open(),new UTF8Encoding(false))) writer.Write(Json.Serialize(manifest));
                    }
                    file.Flush(true);
                }
                ReplaceAtomic(temp, target);
            }
            finally { DeleteQuietly(temp); }
        }

        private static void Extract(ZipArchive archive,string entry,string path,string expected,long limit)
        {
            var input=archive.GetEntry(entry);
            if(input==null || input.Length>limit || input.Length<=0) throw new InvalidDataException("备份缺少有效文件："+entry);
            using(var stream=input.Open())
            using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                if(CopyHash(stream,output,limit)!=expected) throw new InvalidDataException("备份校验失败："+entry);
        }

        internal static Manifest Unpack(string source,string stage)
        {
            using(var file=File.OpenRead(source))
            using(var zip=new ZipArchive(file,ZipArchiveMode.Read))
            {
                var metadata=zip.GetEntry(Metadata);
                if(metadata==null || metadata.Length>8192 || zip.Entries.Count>3)throw new InvalidDataException("无效的工作台完整备份。");
                string json;
                using(var input=metadata.Open())
                using(var bytes=new MemoryStream()) {CopyHash(input,bytes,8192);json=Encoding.UTF8.GetString(bytes.ToArray());}
                var m=Json.Deserialize<Manifest>(json);
                if(m==null || m.version!=1 || (m.media!=null && !WallpaperFiles.ValidName(m.media)))throw new InvalidDataException("不支持的备份版本或壁纸名称。");
                var allowed=new HashSet<string>(new[]{DatabaseName,Metadata},StringComparer.Ordinal);
                if(m.media!=null)allowed.Add("backgrounds/"+m.media);
                if(zip.Entries.Count!=allowed.Count || zip.Entries.Any(e=>!allowed.Remove(e.FullName)))throw new InvalidDataException("备份清单与内容不一致。");
                Extract(zip,DatabaseName,Path.Combine(stage,DatabaseName),m.databaseSha256,DbLimit);
                if(m.media!=null)
                {
                    var mediaPath=Path.Combine(stage,"wallpaper");
                    Extract(zip,"backgrounds/"+m.media,mediaPath,m.mediaSha256,MediaLimit);
                    using(var input=File.OpenRead(mediaPath)) WallpaperFiles.CheckMedia(input,Path.GetExtension(m.media));
                }
                File.WriteAllText(Path.Combine(stage,Metadata),Json.Serialize(m));
                return m;
            }
        }

        internal static Installed Install(string stage,string directory)
        {
            var m=Json.Deserialize<Manifest>(File.ReadAllText(Path.Combine(stage,Metadata)));
            if(m.media==null) return null;
            if(!WallpaperFiles.ValidName(m.media))throw new InvalidDataException("无效的媒体名称。");
            using (var source = File.OpenRead(Path.Combine(stage, "wallpaper")))
                return InstallMedia(source, m.media, directory, m.mediaSha256);
        }

        internal static string CopyLegacyMedia(string sourceDirectory, string directory, string name)
        {
            if (String.IsNullOrEmpty(sourceDirectory) || !WallpaperFiles.ValidName(name) || !WallpaperFiles.IsReadable(sourceDirectory, name))
                return null;
            using (var source = File.OpenRead(Path.Combine(sourceDirectory, "backgrounds", name)))
            {
                try { WallpaperFiles.CheckMedia(source, Path.GetExtension(name)); }
                catch (InvalidDataException) { return null; }
                return InstallMedia(source, name, directory, null).name;
            }
        }

        private static Installed InstallMedia(Stream source, string name, string directory, string expectedHash)
        {
            var folder = WallpaperFiles.DirectoryPath(directory);
            string target = Path.Combine(folder, name), ext = Path.GetExtension(name);
            for (int suffix = 0; File.Exists(target) || Directory.Exists(target); suffix++)
            {
                if (expectedHash == null)
                {
                    expectedHash = CopyHash(source, Stream.Null, MediaLimit);
                    source.Position = 0;
                }
                if (WallpaperFiles.IsReadable(directory, name))
                    using (var old = File.OpenRead(target))
                        if (old.Length == source.Length && CopyHash(old, Stream.Null, MediaLimit) == expectedHash)
                            return new Installed { name = name };
                // A retried migration must find the same file after a failed database write.
                name = "wall-" + expectedHash.Substring(0, 24) + suffix.ToString("x8") + ext;
                target = Path.Combine(folder, name);
            }
            var temp = target + ".tmp-" + Guid.NewGuid().ToString("N");
            try
            {
                using (var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    source.CopyTo(output);
                    output.Flush(true);
                }
                File.Move(temp, target);
                return new Installed { name = name, created = true };
            }
            finally { DeleteQuietly(temp); }
        }
    }
}
