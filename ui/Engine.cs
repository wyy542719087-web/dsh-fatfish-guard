using System;
using System.IO;
using System.Diagnostics;
using System.Linq;
using System.Text;
using System.Reflection;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace Fatfish {
  public sealed class Snapshot {
    public string state, id, target, at, action, kind, profile, reason;
    public bool? enabled;
    public bool legacy;
  }

  internal static class Engine {
    internal static readonly Regex Valid = new Regex(@"^[a-zA-Z0-9_-]{1,28}-[a-f0-9]{12}$");
    static readonly string Root = Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "", "DSH-Guardian");
    static readonly string[] Files = {"storage.mjs","rescue.mjs","messages.mjs","bridge.mjs"};
    static bool Plain(string path) {
      return (File.GetAttributes(path) & FileAttributes.ReparsePoint)==0;
    }
    internal static string[] Discover() {
      if (!Regex.IsMatch(Root,@"^[a-zA-Z]:\\") || !Directory.Exists(Root)) return new string[0];
      if (!Plain(Root)) throw new IOException();
      return Directory.GetDirectories(Root).Where(dir=>Valid.IsMatch(Path.GetFileName(dir)) && Plain(dir)
        && File.Exists(Path.Combine(dir,"rescue.json"))).Select(dir=>Path.GetFileName(dir)).OrderBy(x=>x).ToArray();
    }
    internal static string LabelFor(string folder) {
      // This friendly hint is display-only. The embedded bridge rechecks
      // the full binding and restore point for every single operation.
      string name=folder.Substring(0,folder.Length-13);
      try {
        var path=Path.Combine(Root,folder,"rescue.json");
        if(Plain(path) && new FileInfo(path).Length<32768) {
          var saved=new JavaScriptSerializer {MaxJsonLength=32768,RecursionLimit=4}
            .Deserialize<System.Collections.Generic.Dictionary<string,string>>(File.ReadAllText(path));
          string dir=saved["dir"];
          var home=Path.GetFileName(Path.GetDirectoryName(Path.GetDirectoryName(dir)));
          name=Regex.Replace(home+" / "+Path.GetFileName(dir),@"[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]","");
        }
      } catch {}
      if(name.Length>42)name=name.Substring(0,19)+"…"+name.Substring(name.Length-22);
      return name+"   ·   "+folder.Substring(folder.Length-6);
    }
    static string Node(string folder) {
      var list=new System.Collections.Generic.List<string>();
      var record=Path.Combine(Root,folder,"node.path");
      if(File.Exists(record) && Plain(record) && new FileInfo(record).Length<4096)
        list.Add(File.ReadAllText(record));
      list.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"nodejs","node.exe"));
      foreach(string candidate in list) {
        try {
          if (!Regex.IsMatch(candidate,@"^[a-zA-Z]:\\") || candidate.IndexOfAny(Path.GetInvalidPathChars())>=0 ||
              !String.Equals(Path.GetFileName(candidate),"node.exe",StringComparison.OrdinalIgnoreCase) ||
              !File.Exists(candidate) || !Plain(candidate))continue;
          var info=FileVersionInfo.GetVersionInfo(candidate);
          if(info.ProductName=="Node.js" && (info.FileMajorPart>24 || (info.FileMajorPart==24 && info.FileMinorPart>=2)))
            return Path.GetFullPath(candidate);
        }catch{}
      }
      return null;
    }
    internal static void WaitForWorker(Process child,bool writing,int milliseconds) {
      if(child.WaitForExit(milliseconds))return;
      if(writing){
        // An in-flight file replacement must finish. Never interrupt it.
        child.WaitForExit();
        return;
      }
      // A stuck preview must not prevent the user from closing the window.
      // Only stop the read-only child we just started for this preview.
      try {child.Kill();} catch(InvalidOperationException){}
      child.WaitForExit(2000);
      throw new TimeoutException();
    }
    // Only run the four application resources compiled into this EXE.
    // No shell, arbitrary command-line arguments or third-party modules.
    internal static Snapshot Run(string folder, bool zh, string undoId) {
      if(!Valid.IsMatch(folder) || !Discover().Contains(folder))throw new IOException();
      string node=Node(folder);
      if(node==null)return new Snapshot{state="node"};
      string dir=Path.Combine(Path.GetTempPath(),"fatfish-"+Guid.NewGuid().ToString("N"));
      Directory.CreateDirectory(dir);
      try {
        foreach(var file in Files) {
          using(var source=Assembly.GetExecutingAssembly().GetManifestResourceStream(file))
          using(var dest=new FileStream(Path.Combine(dir,file),FileMode.CreateNew,FileAccess.Write,FileShare.None))
            source.CopyTo(dest);
        }
        var json=new JavaScriptSerializer {MaxJsonLength=32768,RecursionLimit=8};
        var request=new {folder=folder,lang=zh?"zh":"en",op=undoId==null?"preview":"undo",id=undoId,confirmed=undoId!=null};
        var info=new ProcessStartInfo(node,"bridge.mjs") {
          WorkingDirectory=dir,UseShellExecute=false,CreateNoWindow=true,
          RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
          StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        info.EnvironmentVariables.Remove("NODE_PATH");
        info.EnvironmentVariables.Remove("NODE_COMPILE_CACHE");
        using(var child=Process.Start(info)) {
          var output=child.StandardOutput.ReadToEndAsync();
          var errors=child.StandardError.ReadToEndAsync();
          byte[] bytes=Encoding.UTF8.GetBytes(json.Serialize(request));
          child.StandardInput.BaseStream.Write(bytes,0,bytes.Length);
          child.StandardInput.Close();
          WaitForWorker(child,undoId!=null,15000);
          if(child.ExitCode!=0 || !Task.WaitAll(new Task[]{output,errors},4000))throw new IOException();
          var data=json.Deserialize<Snapshot>(output.Result);
          if(data==null || String.IsNullOrEmpty(data.state))throw new IOException();
          return data;
        }
      } finally {
        foreach(string file in Files)try{File.Delete(Path.Combine(dir,file));}catch{}
        try{Directory.Delete(dir,false);}catch{}
      }
    }
  }
}
