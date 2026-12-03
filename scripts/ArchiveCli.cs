using System;
using System.IO;
using System.Text;
namespace Workbench
{
    internal static class ArchiveCli
    {
        private static int Main(string[] args)
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            try
            {
                if(args.Length==5 && args[0]=="write")
                    using(var input=File.OpenRead(args[2])) BackupArchive.Write(args[1],input,args[3],args[4].Length==0 ? null : args[4]);
                else if(args.Length==3 && args[0]=="read") Console.Write(BackupArchive.Json.Serialize(BackupArchive.Unpack(args[1],args[2])));
                else if(args.Length==3 && args[0]=="install") Console.Write(BackupArchive.Json.Serialize(BackupArchive.Install(args[1],args[2])));
                else if(args.Length==4 && args[0]=="legacy-media") Console.Write(BackupArchive.CopyLegacyMedia(args[1],args[2],args[3]));
                else throw new ArgumentException("无效的备份操作。");
                return 0;
            }
            catch(Exception error) {Console.Error.WriteLine(error.Message);return 1;}
        }
    }
}
