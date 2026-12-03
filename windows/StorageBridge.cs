using System;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Win32.SafeHandles;

namespace Workbench
{
    [ComVisible(true)]
    [InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
    public interface IStorageBridge
    {
        string Call(string operation, string key, string data);
    }

    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.None)]
    [ComDefaultInterface(typeof(IStorageBridge))]
    public sealed class StorageBridge : IStorageBridge
    {
        private static readonly Regex AutoBackup = new Regex(
            @"\Aworkbench_auto_backup_(\d{4}-\d{2}-\d{2})\.db\z", RegexOptions.CultureInvariant);
        private static readonly Regex Snapshot = new Regex(
            @"\Aworkbench_pre_(?:upgrade|restore)_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z_[0-9a-f]{8}\.db\z",
            RegexOptions.CultureInvariant);

        internal readonly string DataDirectory;
        private readonly string databasePath;
        private readonly string backupDirectory;
        private readonly string legacyDirectory;
        private bool loadedLegacy;
        private string archiveStage;
        private BackupArchive.Installed installedMedia;
        private Selection import;
        private Selection export;

        internal StorageBridge(string dataDirectory, string legacyDirectory)
        {
            this.DataDirectory = dataDirectory;
            this.legacyDirectory = legacyDirectory;
            this.databasePath = Path.Combine(dataDirectory, "workbench.db");
            this.backupDirectory = Path.Combine(dataDirectory, "backups");
        }

        public string Call(string operation, string key, string data)
        {
            try
            {
                return "+" + Perform(operation, key, data);
            }
            catch (Exception error)
            {
                return "-" + error.Message;
            }
        }

        private string Perform(string operation, string key, string data)
        {
            switch (operation)
            {
                case "directory":
                    return DataDirectory;
                case "databasePath":
                    return databasePath;
                case "readDatabase":
                    return ReadDatabase();
                case "copyLegacyBackups":
                    CopyLegacyBackups();
                    return BackupArchive.CopyLegacyMedia(legacyDirectory, DataDirectory, key) ?? "";
                case "writeDatabase":
                    WriteAtomic(databasePath, Convert.FromBase64String(data));
                    loadedLegacy = false;
                    return "";
                case "writeBackup":
                    WriteAtomic(BackupPath(key), Convert.FromBase64String(data));
                    return "";
                case "backupModified":
                    var file = new FileInfo(BackupPath(key));
                    return file.Exists && !IsReparsePoint(file)
                        ? file.LastWriteTimeUtc.ToString("O", CultureInfo.InvariantCulture) : "";
                case "pruneAutoBackups":
                    PruneAutoBackups(key);
                    return "";
                case "exportBackup":
                    var output = ConsumeSelection(ref export, key);
                    if (SameFile(output, databasePath))
                        throw new IOException("请选择与正在使用的数据库不同的备份路径。");
                    WriteAtomic(output, Convert.FromBase64String(data));
                    return "";
                case "exportFull":
                    var target = ConsumeSelection(ref export, key);
                    if (SameFile(target,databasePath)) throw new IOException("不能覆盖当前数据库。");
                    var split = data.IndexOf('\n');
                    if (split < 0) throw new InvalidDataException("缺少备份参数。");
                    using (var sqlite = new MemoryStream(Convert.FromBase64String(data.Substring(split+1)),false))
                        BackupArchive.Write(target,sqlite,DataDirectory,split==0?null:data.Substring(0,split));
                    return "";
                case "stageFull":
                    var source = ConsumeSelection(ref import,key);
                    if (archiveStage!=null) throw new InvalidOperationException("已有备份正在恢复。");
                    archiveStage=BackupArchive.TempDirectory();
                    try
                    {
                        var manifest=BackupArchive.Unpack(source,archiveStage);
                        return (manifest.media ?? "")+"\n"+Convert.ToBase64String(File.ReadAllBytes(Path.Combine(archiveStage,"workbench.db")));
                    }
                    catch { FinishRestore(false); throw; }
                case "installFull":
                    if (archiveStage==null || installedMedia!=null) throw new InvalidOperationException("没有待恢复的媒体。");
                    installedMedia=BackupArchive.Install(archiveStage,DataDirectory);
                    return installedMedia==null ? "" : installedMedia.name;
                case "finishFull":
                    FinishRestore(key == "commit");
                    return "";
                case "readImport":
                    return Convert.ToBase64String(File.ReadAllBytes(ConsumeSelection(ref import, key)));
                default:
                    throw new InvalidOperationException("此存储操作不可用。");
            }
        }

        private void FinishRestore(bool committed)
        {
            var stage = archiveStage;
            var media = installedMedia;
            archiveStage = null;
            installedMedia = null;
            try
            {
                if (!committed && media != null && media.created) WallpaperFiles.Discard(DataDirectory, media.name);
            }
            finally { BackupArchive.Clean(stage); }
        }

        private string ReadDatabase()
        {
            Directory.CreateDirectory(DataDirectory);
            VerifyBackupDirectory();
            var current = ReadDatabaseIfPresent(databasePath);
            loadedLegacy = false;
            if (current != null) return "A" + Convert.ToBase64String(current);
            if (legacyDirectory != null)
            {
                var legacy = ReadDatabaseIfPresent(Path.Combine(legacyDirectory, "workbench.db"));
                if (legacy != null)
                {
                    loadedLegacy = true;
                    return "L" + Convert.ToBase64String(legacy);
                }
            }
            return "N";
        }

        private static byte[] ReadDatabaseIfPresent(string path)
        {
            try
            {
                if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("无法使用重解析点作为工作台数据库。");
                return File.ReadAllBytes(path);
            }
            catch (FileNotFoundException) { return null; }
            catch (DirectoryNotFoundException) { return null; }
        }

        private void VerifyBackupDirectory()
        {
            var directory = Directory.CreateDirectory(backupDirectory);
            if (IsReparsePoint(directory)) throw new IOException("无法使用重解析点作为工作台备份目录。");
        }

        private string BackupPath(string name)
        {
            if (!AutoBackup.IsMatch(name) && !Snapshot.IsMatch(name))
                throw new ArgumentException("工作台备份文件名无效。");
            VerifyBackupDirectory();
            return Path.Combine(backupDirectory, name);
        }

        private void CopyLegacyBackups()
        {
            if (!loadedLegacy || legacyDirectory == null)
                throw new InvalidOperationException("没有需要迁移的旧版数据。");
            var source = new DirectoryInfo(Path.Combine(legacyDirectory, "backups"));
            if (!source.Exists || IsReparsePoint(source)) return;
            VerifyBackupDirectory();
            foreach (var backup in source.EnumerateFiles())
            {
                if (IsReparsePoint(backup) ||
                    (!String.Equals(backup.Extension, ".db", StringComparison.OrdinalIgnoreCase) &&
                     !String.Equals(backup.Extension, ".sqlite", StringComparison.OrdinalIgnoreCase)))
                    continue;
                var target = Path.Combine(backupDirectory, backup.Name);
                if (!File.Exists(target)) WriteAtomic(target, File.ReadAllBytes(backup.FullName));
            }
        }

        private void PruneAutoBackups(string cutoff)
        {
            DateTime ignored;
            if (!DateTime.TryParseExact(cutoff, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                    DateTimeStyles.None, out ignored))
                throw new ArgumentException("自动备份保留日期无效。");
            VerifyBackupDirectory();
            foreach (var file in new DirectoryInfo(backupDirectory).EnumerateFiles("workbench_auto_backup_*.db"))
            {
                var match = AutoBackup.Match(file.Name);
                if (match.Success && !IsReparsePoint(file) &&
                    String.CompareOrdinal(match.Groups[1].Value, cutoff) < 0)
                    file.Delete();
            }
        }

        private static bool IsReparsePoint(FileSystemInfo entry)
        {
            return (entry.Attributes & FileAttributes.ReparsePoint) != 0;
        }

        private sealed class Selection
        {
            internal readonly string Token;
            internal readonly string Path;
            internal Selection(string path)
            {
                Token = Guid.NewGuid().ToString("N");
                Path = path;
            }
        }

        internal object AuthorizeSelection(string path, bool writing)
        {
            var selected = new Selection(Path.GetFullPath(path));
            if (writing) export = selected;
            else import = selected;
            return new { token = selected.Token, path = selected.Path };
        }

        private static string ConsumeSelection(ref Selection selected, string token)
        {
            if (selected == null || selected.Token != token)
                throw new InvalidOperationException("请在工作台对话框中选择备份文件。");
            var path = selected.Path;
            selected = null;
            return path;
        }

        private static bool SameFile(string first, string second)
        {
            if (String.Equals(Path.GetFullPath(first), Path.GetFullPath(second), StringComparison.OrdinalIgnoreCase))
                return true;
            if (!File.Exists(first) || !File.Exists(second)) return false;
            const FileShare share = FileShare.ReadWrite | FileShare.Delete;
            using (var a = new FileStream(first, FileMode.Open, FileAccess.Read, share))
            using (var b = new FileStream(second, FileMode.Open, FileAccess.Read, share))
            {
                FileIdentity idA, idB;
                if (!GetFileInformationByHandle(a.SafeFileHandle, out idA) ||
                    !GetFileInformationByHandle(b.SafeFileHandle, out idB))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                return idA.VolumeSerialNumber == idB.VolumeSerialNumber &&
                    idA.FileIndexHigh == idB.FileIndexHigh && idA.FileIndexLow == idB.FileIndexLow;
            }
        }

        private static void WriteAtomic(string target, byte[] bytes)
        {
            var temporary = target + ".tmp-" + Guid.NewGuid().ToString("N");
            try
            {
                using (var stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    stream.Write(bytes, 0, bytes.Length);
                    stream.Flush(true);
                }
                const int replaceExisting = 1;
                const int writeThrough = 8;
                if (!MoveFileEx(temporary, target, replaceExisting | writeThrough))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
            }
            finally
            {
                try { File.Delete(temporary); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct FileIdentity
        {
            internal uint FileAttributes;
            internal System.Runtime.InteropServices.ComTypes.FILETIME CreationTime;
            internal System.Runtime.InteropServices.ComTypes.FILETIME LastAccessTime;
            internal System.Runtime.InteropServices.ComTypes.FILETIME LastWriteTime;
            internal uint VolumeSerialNumber, FileSizeHigh, FileSizeLow, NumberOfLinks, FileIndexHigh, FileIndexLow;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetFileInformationByHandle(SafeFileHandle handle, out FileIdentity identity);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool MoveFileEx(string existingFile, string newFile, int flags);
    }
}
