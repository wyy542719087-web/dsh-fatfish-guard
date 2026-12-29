using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.IO;
using System.Text;

namespace Fatfish {
  internal sealed class RescueForm : Form {
    internal bool Zh, Demo, Confirming, Busy;
    internal Snapshot Data=new Snapshot{state="loading"};
    internal string[] Folders=new string[0];
    internal string Folder;
    internal readonly ActionButton Primary=new ActionButton(), Secondary=new ActionButton(), Language=new ActionButton();
    internal readonly ComboBox Profiles=new ComboBox();
    internal readonly Label Brand=new Label(), Category=new Label(), Head=new Label(), Sub=new Label(), Source=new Label(),
      Hint=new Label();
    internal readonly TextBox Target=new TextBox();
    readonly ToolTip Tip=new ToolTip();
    readonly float zoom;
    bool changing,closeAfterRead;
    bool previewOnly;

    int Px(int n){return (int)Math.Round(n*zoom);}
    string T(string zh,string en){return Zh?zh:en;}
    readonly System.Collections.Generic.Dictionary<int,Font> fonts=new System.Collections.Generic.Dictionary<int,Font>();
    Font Typeface(int size,bool bold) {
      int key=size+(Zh?100:0)+(bold?200:0);
      Font value;
      if(!fonts.TryGetValue(key,out value)){
        value=new Font(Zh?"Microsoft YaHei UI":"Segoe UI",size*zoom,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);
        fonts.Add(key,value);
      }
      return value;
    }
    void Place(Control control,int x,int y,int w,int h,int size,bool bold) {
      control.SetBounds(Px(x),Px(y),Px(x+w)-Px(x),Px(y+h)-Px(y));
      control.Font=Typeface(size,bold);
    }
    void LabelAt(Label l,string copy,int x,int y,int w,int h,int size,bool bold,Color fg) {
      l.Text=copy;l.ForeColor=fg;l.TextAlign=ContentAlignment.MiddleLeft;l.UseMnemonic=false;
      Place(l,x,y,w,h,size,bold);Tip.SetToolTip(l,copy);
    }
    internal RescueForm(bool zh, bool preview=false, float testScale=0) {
      Zh=zh;previewOnly=preview;
      AutoScaleMode=AutoScaleMode.None;
      using(var g=CreateGraphics())zoom=testScale>0?testScale:Math.Max(.78f,Math.Min(g.DpiX/96f,
        Math.Min((Screen.FromControl(this).WorkingArea.Height-65)/378f,(Screen.FromControl(this).WorkingArea.Width-15)/640f)));
      StartPosition=FormStartPosition.CenterScreen;FormBorderStyle=FormBorderStyle.FixedSingle;
      MaximizeBox=false;MinimizeBox=true;BackColor=Art.Paper;ForeColor=Art.Ink;DoubleBuffered=true;
      ClientSize=new Size(Px(640),Px(378));KeyPreview=true;
      try {Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);}catch{}
      Controls.AddRange(new Control[]{Secondary,Primary,Language,Profiles,Target,Brand,Category,Head,Sub,Source,Hint});
      Source.BackColor=Color.White;Source.AutoEllipsis=true;
      Target.BorderStyle=BorderStyle.None;Target.ReadOnly=true;Target.Multiline=true;Target.WordWrap=true;
      Target.BackColor=Color.White;Target.ForeColor=Art.Ink;Target.TabStop=true;Target.ShortcutsEnabled=true;
      Primary.Primary=true;Language.Plain=true;
      foreach(var c in new ActionButton[]{Primary,Secondary,Language})c.ScaleFactor=zoom;
      Profiles.DropDownStyle=ComboBoxStyle.DropDownList;Profiles.DropDownWidth=Px(470);
      Profiles.SelectedIndexChanged+=(s,e)=>{
        if(changing||Busy||Profiles.SelectedIndex<0)return;
        if(Profiles.SelectedIndex==0){Folder=null;Data=new Snapshot{state="choose"};Confirming=Demo=false;Render();return;}
        Folder=Folders[Profiles.SelectedIndex-1];Confirming=false;Demo=false;
        LoadState(false);
      };
      Primary.Click+=(s,e)=>MainAction();
      Secondary.Click+=(s,e)=>OtherAction();
      Language.Click+=(s,e)=>SwitchLanguage();
      KeyDown+=(s,e)=>{if(e.KeyCode==Keys.Escape && !Busy){e.Handled=true;if(Confirming||Demo)OtherAction();else Close();}};
      FormClosing+=(s,e)=>{
        if(!Busy || e.CloseReason!=CloseReason.UserClosing)return;
        e.Cancel=true;
        // Let a read clean up its temporary files. A write must finish and
        // show its result before a separate user action can close the window.
        if(!Confirming)closeAfterRead=true;
      };
      Shown+=(s,e)=>{if(!previewOnly)Discover();};
      Render();
    }

    internal void SwitchLanguage() {
      if(Busy)return;
      Zh=!Zh;
      if(Profiles.Items.Count>0){
        changing=true;
        Profiles.Items[0]=T("选择 DSH…","Choose DSH…");
        changing=false;
      }
      if(!previewOnly && !Demo && Folder!=null && (Data.state=="blocked" || Data.state=="busy"))LoadState(false);
      else Render();
    }

    protected override void Dispose(bool disposing) {
      if(disposing)Tip.Dispose();
      base.Dispose(disposing);
      if(disposing){foreach(var f in fonts.Values)f.Dispose();fonts.Clear();}
    }
    internal void Discover() {
      if(Busy)return;
      Demo=Confirming=false;
      try {
        Folders=Engine.Discover();
        changing=true;
        Profiles.Items.Clear();
        Profiles.Items.Add(T("选择 DSH…","Choose DSH…"));
        foreach(string name in Folders)Profiles.Items.Add(Engine.LabelFor(name));
        int index=Folder==null?-1:Array.IndexOf(Folders,Folder);
        if(Folders.Length==1)index=0;
        Folder=index<0?null:Folders[index];
        Profiles.SelectedIndex=index+1;changing=false;
        if(index>=0)LoadState(false);
        else {Data=new Snapshot{state=Folders.Length==0?"empty":"choose"};Render();}
      } catch {changing=false;Data=new Snapshot{state="error"};Render();}
    }

    void LoadState(bool write) {
      if(Busy||Folder==null||previewOnly||IsDisposed||Disposing)return;
      string id=write?Data.id:null;
      if(write&&(!Confirming||String.IsNullOrEmpty(id)||Data.state!="ready"||Demo))return;
      if(!IsHandleCreated)CreateHandle();
      string folder=Folder;
      bool zh=Zh;
      Busy=true;
      Data=new Snapshot{state=write?"writing":"loading"};Render();
      Task.Run(()=>{
        Snapshot result;
        try { result=Engine.Run(folder,zh,id); }
        catch { result=new Snapshot{state=write?"unknown":"error"}; }
        // Dispatch explicitly. A host without a synchronization context can
        // otherwise resume on a worker while the form is being disposed.
        try {
          BeginInvoke((MethodInvoker)delegate{
            if(IsDisposed||Disposing)return;
            Data=result;Busy=false;Confirming=false;
            if(closeAfterRead){Close();return;}
            Render();
          });
        } catch(InvalidOperationException) {
          // The window handle has gone away during shutdown.
        }
      });
    }
    internal void MainAction() {
      if(Busy)return;
      if(Data.state=="ready"){
        if(!Confirming){Confirming=true;Render();Secondary.Focus();return;}
        if(Demo){Confirming=false;Data.state="done";Render();return;}
        LoadState(true);return;
      }
      if(Data.state=="empty"){
        Demo=true;Confirming=false;
        Data=new Snapshot{state="ready",profile="DSH / Web",at=DateTime.UtcNow.ToString("o"),target="mini-counter",
          action="set_bundle",enabled=true,kind="bundles"};
        Render();return;
      }
      if(Data.state=="done" && !Demo){Close();return;}
      Discover();
    }
    internal void OtherAction() {
      if(Busy)return;
      if(Confirming){Confirming=false;Render();return;}
      if(Demo||Data.state=="empty"||Data.state=="ready"||Data.state=="done"){Discover();return;}
      Close();
    }
    protected override void OnPaint(PaintEventArgs e) {
      base.OnPaint(e);
      var g=e.Graphics;
      using(var rule=new Pen(Art.Rule)){
        g.DrawLine(rule,0,Px(57),ClientSize.Width,Px(57));
        g.DrawLine(rule,0,Px(299),ClientSize.Width,Px(299));
        g.DrawLine(rule,Category.Left-Px(12),Px(20),Category.Left-Px(12),Px(38));
      }
      Art.DrawMascot(g,new Rectangle(Px(407),Px(77),Px(204),Px(204)));
    }

    internal void Render() {
      SuspendLayout();
      string state=Data.state;
      bool ready=state=="ready", done=state=="done", reverse=Data.action=="restore";
      bool review=Confirming && ready, multiple=Folders.Length>1 && !Demo;
      bool patch=Data.kind=="patch", disabled=Data.enabled==false;
      string profile=Data.profile??"";
      string time="";
      if(Data.at!=null){
        DateTime instant;
        if(DateTime.TryParse(Data.at,CultureInfo.InvariantCulture,DateTimeStyles.RoundtripKind,out instant))
          time=instant.ToLocalTime().ToString("yyyy-MM-dd  HH:mm:ss",CultureInfo.InvariantCulture);
      }
      if(multiple && Folder!=null && Folder.Length>=6)profile=Folder.Substring(Folder.Length-6)+"  ·  "+profile;
      string operation=reverse?T("还原设置","Restored settings"):
        Data.action=="install_bundle"?T("安装并启用","Installed and enabled"):
        disabled?T("停用","Disabled"):T("启用","Enabled");
      string heading=T("本机记录","Local history"), title=T("正在读取记录…","Checking history…");
      string sub=T("正在查找最近一次插件变更。","Looking for the latest plugin change.");
      string tip="",primary=T("重新检查","Check again"),secondary=T("关闭","Close");
      string target=Data.target??"";
      bool warning=false;
      if(ready) {
        heading=review?T("确认撤销","Confirm undo"):T("最近操作  ·  ","Last change  ·  ")+operation;
        title=target;
        sub=reverse?T("撤销上次还原后，DSH 可能再次无法启动。","Undoing the last restore could prevent DSH from starting again."):
          patch?(disabled?T("将恢复之前的插件开关设置。插件可能会重新运行。","Restoring the previous setting may start this plugin again."):
            T("将恢复此插件启用前的开关设置。","The plugin switch will return to its previous setting.")):
          disabled?T("撤销后会重新启用这个插件包。下次启动 DSH 时，它可能会运行。","Undo will enable this bundle again. It may run the next time DSH starts."):
          T("撤销后会停用这个插件包，保留已安装的文件。","The bundle will stay installed but disabled.");
        tip=T("聊天和项目文件不受影响。","Chats and project files stay unchanged.");
        primary=T("查看撤销详情","Review undo");secondary=Demo?T("退出演练","End demo"):T("刷新","Refresh");
        warning=reverse;
        if(review) {
          heading=reverse?T("撤销上次还原？","Undo the last restore?"):
            patch?T("还原这个插件的设置？","Restore this plugin setting?"):
            disabled?T("重新启用这个插件包？","Enable this bundle again?"):
            T("停用这个插件包？","Disable this bundle?");
          primary=T("确认撤销","Confirm undo");secondary=T("取消","Cancel");
          tip=T("请先停止 DSH 服务。只关闭网页还不够。","Stop the DSH service first. Closing the tab is not enough.");
          if(Data.legacy)tip=T("旧记录只能核对一个文件。先停止 DSH，其他设置有变动请取消。","Stop DSH. Old records check one file only. Cancel if other settings changed.");
        }
      }else if(state=="empty") {
        title=T("暂无可撤销的记录","No changes to undo");
        sub=T("启用护航后，Agent 通过插件管理工具启用或停用插件时会自动存档。","Once enabled, Fatfish Guard records plugin switches made through the agent’s plugin manager.");
        primary=T("演练一次","Try a demo");secondary=T("刷新","Refresh");
        tip=T("演练使用示例记录，不会更改 DSH 设置。","The demo uses sample data and leaves your settings unchanged.");
      }else if(state=="choose"){
        heading=T("本机配置","Local profiles");
        title=T("选择 DSH 配置","Choose a DSH profile");
        sub=T("在窗口上方选择需要还原的配置。每套配置都有独立的变更记录。","Select a profile at the top of the window. Each profile has its own history.");
        tip=T("选好后，请核对插件名和操作时间。","Check the plugin name and time before you undo.");
        primary=T("刷新列表","Refresh list");
      }else if(state=="busy") {
        heading=T("暂时无法撤销","Undo unavailable");
        title=T("DSH 正在运行","DSH is running");
        sub=T("请在启动器里停止 DSH，或关闭启动它的服务窗口，然后重新检查。","Stop DSH from the launcher or close its server window, then check again.");
        tip=T("只关闭浏览器标签页不会停止服务。","Closing the browser tab does not stop the service.");
      }else if(state=="node") {
        heading=T("运行环境","Runtime");
        title=T("找不到 Node.js","Node.js not found");
        sub=T("请恢复 DSH 自带的 Node.js，或安装 Node.js 24.2 或更高版本。","Restore the Node.js runtime included with DSH or install Node.js 24.2 or later.");
      }else if(state=="blocked" || state=="error" || state=="unknown"){
        heading=T("离线救援","Offline recovery");
        title=state=="unknown"?T("还原结果未确认","Restore not verified"):
          state=="blocked"?T("无法撤销","Undo unavailable"):T("无法读取记录","History unavailable");
        sub=Data.reason??T("请确认本机的救援文件和 DSH 配置仍在原位置。","Check that the local recovery files and DSH profile are still in place.");
        tip=T("请保留当前文件，避免覆盖之后的修改。","Keep the current files to protect more recent edits.");
        warning=true;
      }else if(state=="writing"){
        heading=T("离线救援","Offline recovery");
        title=T("正在还原插件设置…","Restoring settings…");
        sub=T("完成前请勿启动 DSH 或关闭此窗口。","Keep this window open and DSH closed until the restore is complete.");
        primary=T("正在还原…","Restoring…");
      }else if(done){
        heading=T("撤销完成","Undo complete");
        title=T("已还原插件设置","Plugin settings restored");
        sub=T("请重新打开 DSH，检查能否正常启动。","Reopen DSH to check that it starts correctly.");
        primary=T("完成","Done");secondary=T("刷新记录","Refresh");
      }
      if(Demo) {
        profile=T("示例配置","Sample profile");
        tip=T("演练模式，不会更改真实配置。","Demo only. Your DSH settings will stay unchanged.");
        if(review)primary=T("模拟撤销","Simulate undo");
        if(done){
          heading=T("演练模式","Demo");
          title=T("演练完成","Demo complete");
          sub=T("已模拟撤销插件变更。实际操作前请先停止 DSH 服务。","Undo simulated. Stop the DSH service before a real restore.");
          primary=T("结束演练","Finish demo");
        }
      }
      Text=T("肥鱼魔王护  ·  DSH 离线救援","Fatfish Guard  ·  DSH Rescue");
      string brand=T("肥鱼魔王护","Fatfish Guard");
      int width=Zh?107:130;
      LabelAt(Brand,brand,25,12,width,32,17,true,Art.Ink);
      LabelAt(Category,Demo?T("演练模式","Demo"):T("DSH 离线救援","DSH Rescue"),25+width+18,14,130,30,14,false,Demo?Art.Accent:Art.Muted);
      Profiles.Visible=multiple;
      Profiles.Enabled=multiple && !Busy && !Confirming;
      if(multiple){Place(Profiles,318,15,198,30,14,false);Profiles.AccessibleName=T("选择 DSH 配置","Choose a DSH profile");}
      Language.Text=T("English","中文");Place(Language,534,12,82,33,14,false);Language.Enabled=!Busy;

      // The action and affected plug-in remain in the same place during review.
      LabelAt(Head,heading,26,81,368,26,15,true,warning?Art.Danger:Art.Accent);
      int size=ready?28:24;
      while(size>19 && TextRenderer.MeasureText(title,Typeface(size,true)).Width>Px(356))size--;
      bool wrap=TextRenderer.MeasureText(title,Typeface(size,true)).Width>Px(356);
      Target.Text=title;
      Target.ScrollBars=wrap?ScrollBars.Vertical:ScrollBars.None;
      Target.AccessibleName=ready?T("插件名","Plugin name"):T("状态","Status");
      Place(Target,29,111,361,wrap?44:39,wrap?15:size,true);
      Target.SelectionStart=0;Target.SelectionLength=0;Target.ScrollToCaret();Tip.SetToolTip(Target,title);
      bool hasTime=time.Length>0;
      string info=ready?profile:(target.Length>0?target:profile);
      bool meta=hasTime||info.Length>0;
      Source.Visible=meta;
      if(meta)LabelAt(Source,time+(hasTime&&info.Length>0?"   ·   ":"")+info,26,wrap?160:154,367,24,13,false,Art.Muted);
      else {Source.Text="";Source.SetBounds(0,0,0,0);}
      int top=meta?(wrap?193:190):157;
      LabelAt(Sub,sub,26,top,369,258-top,16,false,Art.Ink);
      Sub.TextAlign=ContentAlignment.TopLeft;
      LabelAt(Hint,tip,26,258,370,39,13,false,review&&!Demo?Art.Danger:Art.Muted);
      Primary.Text=primary;Secondary.Text=secondary;Primary.Warn=review&&reverse;
      Primary.Enabled=Secondary.Enabled=!Busy;
      Primary.Visible=true;Secondary.Visible=!(Demo&&done);
      // Reposition the destructive action so the second half of a double
      // click on Review can never authorize a write.
      Place(Secondary,Confirming?484:27,315,128,39,15,false);
      Place(Primary,Confirming?27:442,315,171,39,15,true);
      ResumeLayout(false);Invalidate(true);
    }
  }

  internal static class Program {
    [STAThread] static void Main(){
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      bool zh=Path.GetFileName(Application.ExecutablePath).Contains("打不开") ||
        (!Path.GetFileName(Application.ExecutablePath).StartsWith("DSH won",StringComparison.OrdinalIgnoreCase)
          && CultureInfo.CurrentUICulture.TwoLetterISOLanguageName=="zh");
      Application.Run(new RescueForm(zh));
    }
  }
}
