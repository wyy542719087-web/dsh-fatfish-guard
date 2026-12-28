using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace Fatfish {
  internal static class Art {
    internal static readonly Color Ink=C("191C2C"), Accent=C("384BC0"), Paper=Color.White,
        Muted=C("555C70"), Rule=C("E1E4ED"), Hover=C("F0F3FF"), Danger=C("AB351D");
    internal static Color C(string hex) {return ColorTranslator.FromHtml("#"+hex);}
    static GraphicsPath Round(float x,float y,float w,float h,float r) {
      var path=new GraphicsPath();
      path.AddArc(x,y,2*r,2*r,180,90);
      path.AddArc(x+w-2*r,y,2*r,2*r,270,90);
      path.AddArc(x+w-2*r,y+h-2*r,2*r,2*r,0,90);
      path.AddArc(x,y+h-2*r,2*r,2*r,90,90);
      path.CloseFigure();return path;
    }
    internal static void Box(Graphics g,Color fill,Color outline,float x,float y,float w,float h,float r) {
      using(var path=Round(x,y,w,h,r))
      using(var brush=new SolidBrush(fill))
      using(var pen=new Pen(outline)) {
        g.FillPath(brush,path);
        g.DrawPath(pen,path);
      }
    }
    static readonly Bitmap Portrait=LoadPortrait();
    static Bitmap LoadPortrait(){
      using(var stream=typeof(Art).Assembly.GetManifestResourceStream("mascot.png"))
      using(var decoded=new Bitmap(stream))return new Bitmap(decoded);
    }

    // The full illustration belongs in the window. For the small taskbar
    // and DSH icons, frame the face instead of shrinking the entire figure.
    internal static void DrawMascot(Graphics g,Rectangle dest,bool head=false) {
      var save=g.Save();
      g.InterpolationMode=InterpolationMode.HighQualityBicubic;
      g.PixelOffsetMode=PixelOffsetMode.HighQuality;
      g.CompositingQuality=CompositingQuality.HighQuality;
      if(head){
        using(var circle=new GraphicsPath()){
          circle.AddEllipse(dest);
          g.SetClip(circle,CombineMode.Intersect);
          g.FillRectangle(Brushes.AliceBlue,dest);
          g.DrawImage(Portrait,dest,65,1,244,244,GraphicsUnit.Pixel);
        }
      } else {
        g.DrawImage(Portrait,dest,0,0,Portrait.Width,Portrait.Height,GraphicsUnit.Pixel);
      }
      g.Restore(save);
    }
    internal static void WriteIco(string path) {
      int[] sizes={16,24,32,48,64,128,256};
      var images=new byte[sizes.Length][];
      for(int i=0;i<sizes.Length;i++) {
        using(var bmp=new Bitmap(sizes[i],sizes[i]))
        using(var g=Graphics.FromImage(bmp))
        using(var stream=new MemoryStream()){
          DrawMascot(g,new Rectangle(0,0,sizes[i],sizes[i]),true);
          bmp.Save(stream,ImageFormat.Png);images[i]=stream.ToArray();
        }
      }
      using(var file=new BinaryWriter(File.Create(path))){
        file.Write((ushort)0);file.Write((ushort)1);file.Write((ushort)sizes.Length);
        int offset=6+sizes.Length*16;
        for(int i=0;i<sizes.Length;i++){
          file.Write((byte)sizes[i]);file.Write((byte)sizes[i]);file.Write((ushort)0);
          file.Write((ushort)1);file.Write((ushort)32);file.Write(images[i].Length);file.Write(offset);
          offset+=images[i].Length;
        }
        foreach(var bytes in images)file.Write(bytes);
      }
    }
  }

  internal class ActionButton : Button {
    internal bool Primary,Warn,Plain;
    internal float ScaleFactor=1;
    bool hover;
    internal ActionButton() {
      FlatStyle=FlatStyle.Flat;FlatAppearance.BorderSize=0;Cursor=Cursors.Hand;
      UseVisualStyleBackColor=false;
      SetStyle(ControlStyles.UserPaint|ControlStyles.OptimizedDoubleBuffer|ControlStyles.ResizeRedraw,true);
    }
    protected override void OnMouseEnter(EventArgs e){hover=true;Invalidate();base.OnMouseEnter(e);}
    protected override void OnMouseLeave(EventArgs e){hover=false;Invalidate();base.OnMouseLeave(e);}
    protected override void OnPaint(PaintEventArgs e){
      var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;g.Clear(Parent.BackColor);
      Color b=Primary?(Warn?Art.Danger:Art.Accent):Color.White;
      if(hover && Enabled)b=Primary?ControlPaint.Dark(b,.1f):Art.Hover;
      if(!Enabled)b=Art.C("E8EBF4");
      if(!Plain || hover) Art.Box(g,b,Primary||Plain?b:Art.C("C3C8D7"),1,1,Width-3,Height-3,6*ScaleFactor);
      TextRenderer.DrawText(g,Text,Font,ClientRectangle,!Enabled?Art.Muted:Primary?Color.White:Plain?Art.Accent:Art.Ink,
        TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix);
      if(Focused&&ShowFocusCues) ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(ClientRectangle,-6,-6));
    }
  }
}
