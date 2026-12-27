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
      Action=new Label(), When=new Label(), Hint=new Label();
    internal readonly TextBox Target=new TextBox();
    readonly ToolTip Tip=new ToolTip();
    readonly float zoom;
    bool changing;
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
      control.SetBounds(Px(x),Px(y),Px(w),Px(h));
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
        Math.Min((Screen.FromControl(this).WorkingArea.Height-65)/522f,(Screen.FromControl(this).WorkingArea.Width-15)/644f)));
      StartPosition=FormStartPosition.CenterScreen;FormBorderStyle=FormBorderStyle.FixedSingle;
      MaximizeBox=false;MinimizeBox=true;BackColor=Art.Paper;ForeColor=Art.Ink;DoubleBuffered=true;
      ClientSize=new Size(Px(644),Px(522));KeyPreview=true;
      try {Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);}catch{}
      Controls.AddRange(new Control[]{Secondary,Primary,Language,Profiles,Target,Brand,Category,Head,Sub,Source,Action,When,Hint});
      foreach(var c in new Label[]{Source,Action,When}) {c.BackColor=Color.White;c.AutoEllipsis=true;}
      Target.BorderStyle=BorderStyle.None;Target.ReadOnly=true;Target.Multiline=true;Target.WordWrap=true;
      Target.BackColor=Color.White;Target.ForeColor=Art.Ink;Target.TabStop=true;Target.ShortcutsEnabled=true;
      Primary.Primary=true;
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
      FormClosing+=(s,e)=>{if(Busy && Confirming && e.CloseReason==CloseReason.UserClosing)e.Cancel=true;};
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

    async void LoadState(bool write) {
      if(Busy||Folder==null||previewOnly)return;
      string id=write?Data.id:null;
      if(write&&(!Confirming||String.IsNullOrEmpty(id)||Data.state!="ready"||Demo))return;
      Busy=true;
      Data=new Snapshot{state=write?"writing":"loading"};Render();
      try {Data=await Task.Run(()=>Engine.Run(Folder,Zh,id));}
      catch { Data=new Snapshot{state=write?"unknown":"error"}; }
      Busy=false;Confirming=false;
      if(!IsDisposed)Render();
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
      var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;g.ScaleTransform(zoom,zoom);
      Art.Fish(g,32,24,52,true);
      Art.Box(g,Color.White,Art.Rule,32,202,580,166,16);
      using(var fill=new SolidBrush(Confirming?Art.C("FFF0DC"):Art.Mint))g.FillEllipse(fill,471,226,114,114);
      Art.Fish(g,472,228,112,false);
      using(var dot=new SolidBrush(Confirming?Art.Coral:Art.Sea)){
        g.FillEllipse(dot,463,243,6,6);g.FillEllipse(dot,572,317,8,8);g.FillEllipse(dot,584,307,4,4);
      }
    }

    internal void Render() {
      SuspendLayout();
      string state=Data.state;
      bool ready=state=="ready", done=state=="done", reverse=Data.action=="restore";
      bool multiple=Folders.Length>1 && !Demo;
      string profile=Data.profile??(Folder==null?"":Folder);
      string title=T("正在找你的上一步","Looking for your last change");
      string sub=T("只看这台电脑上的护航记录。","Checking this computer for restore points.");
      string action=T("本机救援","Local rescue"), target=Data.target??"DeepSeek Harness";
      string time=T("不联网，也不调用模型","No network or model calls");
      string tip=T("聊天、项目文件和插件源码都留在原处。","Your chats, work files and plugin code stay put.");
      string primary=T("重新检查","Check again"), secondary=T("关闭","Close");
      if(Data.at!=null){
        DateTime instant;
        if(DateTime.TryParse(Data.at,CultureInfo.InvariantCulture,DateTimeStyles.RoundtripKind,out instant))
          time=instant.ToLocalTime().ToString("yyyy-MM-dd   HH:mm:ss",CultureInfo.InvariantCulture);
      }
      if(Data.action!=null){
        action=reverse?T("最近一步  /  已恢复配置","Last step  /  Restored settings"):
          Data.action=="install_bundle"?T("最近一步  /  安装并启用","Last step  /  Installed and enabled"):
          Data.enabled==false?T("最近一步  /  停用插件","Last step  /  Disabled"):
          T("最近一步  /  启用插件","Last step  /  Enabled");
      }
      if(ready) {
        title=reverse?T("上一次已经救援过了","You already ran rescue"):T("这一步，还能撤销","You can undo this one");
        sub=reverse?T("再撤销一次会回到救援前，可能让 DSH 再次打不开。","Another undo returns to the state before rescue. DSH could stop opening again."):
          Data.enabled==false?T("你上次停用了这个插件。撤销后，它可能会重新运行。","You disabled this plugin. Undoing that change may start it again."):
          T("如果装完它 DSH 就打不开了，可以试试撤销这次启用。","If DSH stopped opening right after this change, try undoing it.");
        primary=T("看看怎么撤销","Review undo");secondary=Demo?T("退出演练","End demo"):T("重新检查","Refresh");
        tip=Data.kind=="patch"?T("只还原这套配置的插件补丁。聊天、项目文件和插件源码都不动。","Only the plugin patch changes. Your chats, work files and code stay put."):
          T("只还原插件包的启用列表。不会卸载插件，也不会动聊天和项目文件。","Only the activation list changes. Installed bundles, chats and work files stay put.");
        if(Confirming) {
          title=reverse?T("确定回到救援之前？","Go back to before rescue?"):T("就撤销这一步？","Undo just this change?");
          sub=T("请先完全退出 DSH 服务。只关浏览器还不够。","Stop the DSH service first. Closing the browser alone is not enough.");
          primary=T("已退出 DSH，确认撤销","DSH is stopped. Undo");secondary=T("先不动","Go back");
          if(reverse)tip=T("注意，撤销上次救援可能让故障重现。","Careful. Undoing the last rescue could bring back the crash.");
          if(Data.legacy)sub=T("旧版记录只能核对目标文件。请先停止 DSH，其他配置变过就取消。","Older records check one file only. Stop DSH and cancel if other settings have changed.");
        }
      }else if(state=="empty") {
        title=T("鱼兜还是空的","Nothing in the net yet");
        sub=T("启用后，Agent 用插件管理工具改开关时，我会先帮你存一手。","Once active, I save switches your agent changes with the DSH plugin manager.");
        action=T("上手试试看","Try a practice run");
        target=T("先练一次，不动真文件","Take a test swim");
        time=T("约 10 秒  /  随时能退出","About 10 seconds  /  No files touched");
        primary=T("演练一次","Try a demo");secondary=T("重新检查","Refresh");
        tip=T("刚装好？重启 DSH 后，问问 Agent「肥鱼魔王护准备好了吗？」","Just installed? Restart DSH and ask your agent “Is Fatfish Guard ready?”");
      }else if(state=="choose"){
        title=T("这次要救哪一个？","Which profile needs help?");
        sub=T("在右上角选出打不开的那套 DSH，再核对插件名和时间。每套 DSH 单独存档。","Pick a profile at the top right, then check the plugin and time. Each profile has its own history.");
        action=T("等你选好 DSH","Choose a profile above");
        target=T("还没选，先不动","No changes yet");
      }else if(state=="busy") {
        title=T("DSH 还在跑，先等等","DSH is still running");
        sub=T("只关网页还不够。请在启动器里停止这套 DSH，或关闭启动它的服务窗口，再回来检查。","Use Stop in the DSH launcher or close its server window, then check again. Closing a browser tab alone is not enough.");
        primary=T("退出后重新检查","Check after exit");
      }else if(state=="node") {
        title=T("没找到 Node.js","I cannot find Node.js");
        sub=T("请恢复 DSH 自带的 Node.js，或在这台电脑上安装 Node.js 24.2 以上版本。","Restore the Node.js runtime that came with DSH, or install Node.js 24.2 or later on this PC.");
      }else if(state=="blocked"||state=="error"||state=="unknown"){
        title=state=="unknown"?T("还不能确认恢复结果","I could not verify the result"):T("这次先不动","Let’s leave it alone");
        sub=Data.reason??T("请检查救援目录和配置是否还在，再检查一次。","Check that the rescue folder and profile still exist, then try again.");
        tip=T("先保留现在的文件。如果后来改过配置，别用旧存档覆盖它。","Keep the files as they are. Avoid overwriting newer edits with an older copy.");
      }else if(state=="writing"){
        primary=T("撤销中…","Undoing…");
        title=T("正在捞回上一步","Restoring your settings");
        sub=T("正在复核文件，请先别启动 DSH。","Checking the files one more time. Keep DSH closed for now.");
      }else if(done){
        title=T("捞回来了","Settings restored");
        sub=T("再打开 DSH 试试吧。配置已经还原，是否能正常启动还要你确认。","Reopen DSH and try it out. The settings are back, but I cannot verify startup here.");
        action=T("刚刚撤销的改动","Change just undone");
        primary=T("完成","Done");secondary=T("查看最新记录","Check history");
      }
      if(Demo) {
        tip=T("演练模式  /  这里用的是模拟记录，不读写你的 DSH 配置。","Practice mode  /  This sample never reads or writes your DSH settings.");
        if(Confirming){sub=T("真救援前先退出 DSH 服务。这次是演练，直接点下面的按钮就行。","For a real rescue, stop DSH first. This is a demo, so go ahead and try it.");primary=T("模拟撤销","Simulate undo");}
        if(done){title=T("演练完成，真文件没动","Demo complete");sub=T("下次遇到插件问题，就按刚才的步骤来。","That was a practice run. Your real files are untouched.");primary=T("结束演练","Finish demo");}
      }
      Text=T("肥鱼魔王护  ·  DSH 离线救援","Fatfish Guard  ·  DSH Rescue");
      LabelAt(Brand,T("肥鱼魔王护","Fatfish Guard"),98,20,227,33,20,true,Art.Ink);
      LabelAt(Category,Demo?T("演练模式","Practice mode"):T("DeepSeek Harness  /  离线救援","DeepSeek Harness  /  Offline rescue"),99,52,230,24,13,false,Art.Muted);
      Profiles.Visible=multiple;
      Profiles.Enabled=multiple && !Busy && !Confirming;
      if(multiple){Place(Profiles,332,30,166,32,14,false);Profiles.AccessibleName=T("选择 DSH","Choose a DSH profile");}
      Language.Text=T("English","中文");Place(Language,516,26,96,38,14,false);Language.Enabled=!Busy;
      LabelAt(Head,title,32,94,584,51,Zh?30:29,true,Art.Ink);
      LabelAt(Sub,sub,33,144,578,49,16,false,Art.Muted);
      if(multiple && Folder!=null && Folder.Length>=6)profile=Folder.Substring(Folder.Length-6)+"   ·   "+profile;
      LabelAt(Source,Demo?T("演练用的 DSH  /  Web","Sample profile  /  Web"):String.IsNullOrEmpty(profile)?T("这台电脑","This computer"):profile,55,213,390,26,13,false,Art.Muted);
      LabelAt(Action,action,55,242,394,26,15,true,Art.Sea);
      bool longer=TextRenderer.MeasureText(target,Typeface(20,true)).Width>Px(386);
      Target.Text=target;
      Target.ScrollBars=longer?ScrollBars.Vertical:ScrollBars.None;
      Target.AccessibleName=T("插件或记录","Plugin or record");
      Place(Target,56,273,392,longer?43:52,longer?15:20,true);
      Target.SelectionStart=0;Target.SelectionLength=0;Target.ScrollToCaret();Tip.SetToolTip(Target,target);
      LabelAt(When,time,55,325,405,26,14,false,Art.Muted);
      LabelAt(Hint,tip,33,377,579,53,14,false,Confirming&&reverse?Art.C("A73223"):Art.Muted);
      Primary.Text=primary;Secondary.Text=secondary;Primary.Warn=Confirming&&reverse;
      Primary.Enabled=Secondary.Enabled=!Busy;
      Primary.Visible=true;Secondary.Visible=!(Demo&&done);
      // A double click on Review must never also press Undo.
      Place(Secondary,Confirming?448:32,449,164,48,16,false);
      Place(Primary,Confirming?32:365,449,247,48,16,true);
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
