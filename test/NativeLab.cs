// Compiled as a separate, test-only console entry. No windows are shown.
using System;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Drawing.Imaging;
using System.Web.Script.Serialization;
using System.Threading;
using System.Reflection;
using System.Diagnostics;

namespace Fatfish {
  internal static class NativeLab {
    static void Check(bool ok,string what){if(!ok)throw new Exception(what);}
    static void Saved(RescueForm f,string dest){
      f.Render();
      using(var bitmap=new Bitmap(f.Width,f.Height)) {
        f.DrawToBitmap(bitmap,f.ClientRectangle.Size==f.Size?f.ClientRectangle:new Rectangle(0,0,f.Width,f.Height));
        using(var content=bitmap.Clone(new Rectangle((f.Width-f.ClientSize.Width)/2,
            f.Height-f.ClientSize.Height-(f.Width-f.ClientSize.Width)/2,f.ClientSize.Width,f.ClientSize.Height),PixelFormat.Format32bppArgb)){
          // DrawToBitmap on an unshown Form omits its child windows.
          // Composite each native control at its actual layout coordinates.
          using(var pg=Graphics.FromImage(content)){
            foreach(Control control in f.Controls){
              if(control.Width==0 || control.Height==0)continue;
              if(control==f.Profiles && (f.Folders.Length<=1||f.Demo))continue;
              if(control==f.Secondary && f.Demo && f.Data.state=="done")continue;
              using(var b=new Bitmap(control.Width,control.Height)){
                control.DrawToBitmap(b,new Rectangle(0,0,b.Width,b.Height));
                pg.DrawImageUnscaled(b,control.Left,control.Top);
              }
            }
          }
          content.Save(dest,ImageFormat.Png);
        }
      }
    }
    static void Verify(RescueForm f){
      foreach(Control c in new Control[]{f.Head,f.Sub,f.Target,f.Hint,f.Brand,f.Category,f.Source}){
        if(c.Width==0 || c.Height==0)continue;
        Check(f.ClientRectangle.Contains(c.Bounds),"Outside viewport "+c.Text);
        foreach(Control o in new Control[]{f.Head,f.Sub,f.Target,f.Hint,f.Brand,f.Category,f.Source}){
          if(c==o||o.Width==0||o.Height==0)continue;
          Check(!c.Bounds.IntersectsWith(o.Bounds),"Control covered: "+c.Text+" / "+o.Text);
        }
      }
      foreach(var label in new Label[]{f.Head,f.Sub,f.Hint,f.Brand,f.Category}){
        var size=TextRenderer.MeasureText(label.Text,label.Font,new Size(label.Width,999),
          TextFormatFlags.WordBreak|TextFormatFlags.NoPrefix);
        Check(size.Height<=label.Height+2,"Text overflow "+label.Text+" "+size+" available "+label.Size);
      }
      foreach(var button in new Button[]{f.Primary,f.Secondary,f.Language}){
        var size=TextRenderer.MeasureText(button.Text,button.Font);
        Check(size.Width<button.Width-4,"Button overflow "+button.Text);
      }
    }
    static void Drain(RescueForm f){
      for(int i=0;i<700 && f.Busy;i++){Application.DoEvents();Thread.Sleep(15);}
      Check(!f.Busy,"operation timeout");
    }
    [STAThread] static void Main(string[] args){
      Console.OutputEncoding=new System.Text.UTF8Encoding(false);
      try {Run(args);}catch(Exception e){Console.Error.WriteLine(e.GetType()+" "+e.Message+" "+e.StackTrace);Environment.ExitCode=1;}
    }
    static void Run(string[] args){
      if(args[0]=="idle"){Thread.Sleep(250);return;}
      if(args[0]=="timeout"){
        var start=new ProcessStartInfo(Application.ExecutablePath,"idle"){UseShellExecute=false,CreateNoWindow=true};
        using(var child=Process.Start(start)){
          bool timedOut=false;
          try {Engine.WaitForWorker(child,false,1);}catch(TimeoutException){timedOut=true;}
          Check(timedOut && child.HasExited,"preview timeout left a worker behind");
        }
        using(var child=Process.Start(start)){
          Engine.WaitForWorker(child,true,1);
          Check(child.HasExited && child.ExitCode==0,"write worker interrupted");
        }
        Console.WriteLine("PASS  preview timeout, write completion");
        return;
      }
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      if(args[0]=="icon"){Art.WriteIco(args[1]);return;}
      if(args[0]=="avatar"){
        using(var bitmap=new Bitmap(96,96)){
          using(var g=Graphics.FromImage(bitmap))Art.DrawMascot(g,new Rectangle(0,0,96,96),true);
          bitmap.Save(args[1],ImageFormat.Png);
        }
        return;
      }
      if(args[0]=="shipped"){
        // Exercise the form from the exact extracted WinExe, including its
        // embedded modules. Keep it invisible in the synthetic test profile.
        var app=Assembly.LoadFile(Path.GetFullPath(args[1]));
        Check(app.EntryPoint.DeclaringType.FullName=="Fatfish.Program","not the release program");
        var type=app.GetType("Fatfish.RescueForm",true);
        var flags=BindingFlags.Instance|BindingFlags.NonPublic|BindingFlags.Public;
        using(var form=(Form)Activator.CreateInstance(type,flags,null,new object[]{args[2]=="zh",false,1f},null)){
          Func<string,object> get=n=>type.GetField(n,flags).GetValue(form);
          Func<string,string> data=n=>(string)get("Data").GetType().GetField(n).GetValue(get("Data"));
          Action<string> call=n=>{
            type.GetMethod(n,flags).Invoke(form,null);
            for(int i=0;i<800 && (bool)get("Busy");i++){Application.DoEvents();Thread.Sleep(15);}
            Check(!(bool)get("Busy"),"timeout");
          };
          call("Discover");
          Check(data("state")=="ready" && data("target")==args[3],"unexpected recovery target/state "+data("state"));
          call("MainAction");Check((bool)get("Confirming"),"missing review");
          call("OtherAction");Check(!(bool)get("Confirming"),"missing cancel");
          call("MainAction");call("MainAction");
          Check(data("state")=="done","undo failed "+data("state"));
        }
        Console.WriteLine("PASS  shipped window and embedded recovery code");
        return;
      }
      if(args[0]=="preview"||args[0]=="undo"){
        var folders=Engine.Discover();
        Check(folders.Length==1,"expected one test profile");
        var snap=Engine.Run(folders[0],args[1]=="zh",args[0]=="undo"?args[2]:null);
        Console.WriteLine(new JavaScriptSerializer().Serialize(snap));
        return;
      }
      if(args[0]=="multi"){
        using(var f=new RescueForm(true)){
          f.Discover();Drain(f);
          Check(f.Data.state=="choose"&&f.Folder==null&&f.Folders.Length==2,"ambiguous auto-selection");
          f.SwitchLanguage();
          Check(f.Profiles.SelectedIndex==0&&f.Folder==null,"language auto-selected");
          f.Profiles.SelectedIndex=1;Drain(f);
          string id=f.Data.id;
          Check(f.Data.state=="ready"&&id!=null,"wrong first profile");
          f.MainAction();
          Check(f.Confirming && !f.Profiles.Enabled,"selector available during review");
          f.OtherAction();
          f.Profiles.SelectedIndex=2;Drain(f);
          Check(f.Data.state=="ready" && f.Data.id!=id && !f.Confirming,"cross-profile consent");
          f.SwitchLanguage();Drain(f);
          Check(f.Data.target==args[1],"unexpected target");
          f.MainAction();f.MainAction();Drain(f);
          Check(f.Data.state=="done","wrong multi restore");
          Console.WriteLine("PASS  selection, language, isolated consent and undo");
        }
        return;
      }
      if(args[0]=="dispatch"){
        // Unshown forms can lose the implicit WinForms context between
        // DoEvents calls. Completion must still run on the window thread.
        WindowsFormsSynchronizationContext.AutoInstall=false;
        SynchronizationContext.SetSynchronizationContext(null);
        Control.CheckForIllegalCrossThreadCalls=true;
        using(var f=new RescueForm(true)){
          var owner=Thread.CurrentThread.ManagedThreadId;
          int wrong=0,completed=0;
          f.Primary.EnabledChanged+=(s,e)=>{
            if(Thread.CurrentThread.ManagedThreadId!=owner)Interlocked.Increment(ref wrong);
            if(f.Primary.Enabled)Interlocked.Increment(ref completed);
          };
          f.Discover();Drain(f);
          for(int i=0;i<200 && Volatile.Read(ref completed)==0;i++){Application.DoEvents();Thread.Sleep(5);}
          Check(Volatile.Read(ref wrong)==0,"background thread refreshed a control");
          Check(completed==1 && f.Data.state=="ready" && f.Primary.Enabled,"missing UI update");
          f.Discover();Check(f.Busy,"read ended without window dispatch");
          f.Close();Drain(f);
          Check(f.IsDisposed,"close during a read left the window open");
          Console.WriteLine("PASS  window-thread update and close during read without an implicit context");
        }
        return;
      }
      if(args[0]=="exercise"){
        using(var f=new RescueForm(args[1]=="zh")){
          f.Discover();Drain(f);
          Check(f.Data.state=="ready","initial "+f.Data.state+" "+f.Data.reason);
          string id=f.Data.id;
          var review=f.Primary.Bounds;
          f.MainAction();Check(f.Confirming,"missing review");
          Check(!f.Primary.Bounds.IntersectsWith(review),"double click can confirm");
          f.OtherAction();Check(!f.Confirming && f.Data.id==id,"cancel changed the snapshot");
          f.MainAction();f.MainAction();
          Check(f.Busy,"write ended without window dispatch");
          f.Close();
          Check(!f.IsDisposed,"closed during a write");
          Drain(f);
          Check(!f.IsDisposed && f.Data.state=="done","failed "+f.Data.state);
          Console.WriteLine("PASS  native preview, review, cancel, confirm, verified restore");
        }
        return;
      }
      int count=0;
      foreach(bool zh in new bool[]{true,false})foreach(float scale in new float[]{1f,1.25f,1.5f,2f}){
        using(var f=new RescueForm(zh,true,scale)) {
          string pre=Path.Combine(args[1],(zh?"zh-":"en-"));
          foreach(var state in new[]{"empty","choose","node","busy","error","unknown","ready","confirm","reverse","done","writing","legacy","long","blocked","disabled","patch","install","again","loading","longReview","firstError","multiReady"}) {
            f.Folders=state=="choose"?new string[]{"a","b"}:new string[0];
            if(state=="choose"){f.Profiles.Items.Add(zh?"选择 DSH…":"Choose DSH…");f.Profiles.SelectedIndex=0;}
            f.Data=new Snapshot{state=state,profile="home / web",target="mini-counter",action="set_bundle",enabled=true,
              kind="bundles",at="2026-12-27T22:45:00+08:00",reason=zh?"相关配置已有变化，已停止自动撤销。":"Related settings have changed. Undo is paused to protect your edits."};
            f.Confirming=state=="confirm" || state=="reverse" || state=="legacy" || state=="longReview";
            if(state=="empty"||state=="choose"||state=="node"||state=="error"||state=="loading"||state=="writing"||state=="firstError"){
              f.Data.target=f.Data.action=f.Data.profile=f.Data.at=f.Data.reason=null;
            }
            if(state=="firstError")f.Data.state="blocked";
            if(state=="multiReady"){f.Folders=new string[]{"web-abcdef000001","web-abcdef000002"};f.Folder=f.Folders[0];f.Data.state="ready";}
            if(state=="disabled"){f.Data.state="ready";f.Data.enabled=false;}
            if(state=="patch"){f.Data.state="ready";f.Data.enabled=false;f.Data.kind="patch";}
            if(state=="install"){f.Data.state="ready";f.Data.action="install_bundle";}
            if(state=="again"){f.Data.state="ready";f.Data.action="restore";f.Data.enabled=null;}
            if(state=="longReview"){f.Data.target="@example/"+new string('m',205);f.Data.enabled=false;}
            if(state=="long"){f.Data.state="ready";f.Data.target="@example/"+new string('m',205);}
            if(f.Confirming)f.Data.state="ready";
            if(state=="reverse")f.Data.action="restore";
            if(state=="legacy")f.Data.legacy=true;
            f.Render();Verify(f);
            if(!String.IsNullOrEmpty(args[1]) && (scale==1f || scale==1.5f && state=="long"))
              Saved(f,pre+state+(scale==1f?"":"-large")+".png");
            count++;
          }
          f.Folders=new string[0];f.Data=new Snapshot{state="empty"};f.Confirming=false;f.MainAction();
          Check(f.Demo && f.Data.state=="ready","demo did not start");
          f.MainAction();Check(f.Confirming,"demo review");f.MainAction();
          Check(f.Demo && f.Data.state=="done","demo did not finish");Verify(f);
        }
      }
      Console.WriteLine("PASS  "+count+" window layouts with overlap checks plus bilingual demo flows");
    }
  }
}
