using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace Fatfish {
  internal static class Art {
    internal static readonly Color Ink=C("103341"), Sea=C("007464"), Coral=C("EB633F"), Paper=C("F5F8F6"),
        Muted=C("44626A"), Rule=C("D5E3DF"), Mint=C("D6F2E9"), Gold=C("FFCC54");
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
    static void Shape(Graphics g,Color fill,Point[] pts,Pen pen) {
      using(var brush=new SolidBrush(fill))g.FillPolygon(brush,pts);
      g.DrawPolygon(pen,pts);
    }
    // The tiny fish king is drawn locally at the native display resolution.
    internal static void Fish(Graphics g,float x,float y,float size,bool tile) {
      var save=g.Save();g.TranslateTransform(x,y);g.ScaleTransform(size/128f,size/128f);
      g.SmoothingMode=SmoothingMode.AntiAlias;
      if(tile)Box(g,Ink,Ink,1,1,126,126,31);
      using(var edge=new Pen(Ink,4f))
      using(var belly=new SolidBrush(C("FFE1A0")))
      using(var skin=new SolidBrush(C("FF865C")))
      using(var dark=new SolidBrush(Ink)) {
        edge.LineJoin=LineJoin.Round;edge.StartCap=LineCap.Round;edge.EndCap=LineCap.Round;
        Shape(g,Coral,new[]{new Point(39,76),new Point(9,55),new Point(13,78),new Point(8,99)},edge);
        Shape(g,Gold,new[]{new Point(52,45),new Point(43,21),new Point(61,28),new Point(70,10),new Point(80,27),new Point(99,18),new Point(92,45)},edge);
        g.FillEllipse(skin,25,36,91,76);
        using(var mask=new GraphicsPath()) {
          mask.AddEllipse(25,36,91,76);
          var clip=g.Save();g.SetClip(mask);
          g.FillEllipse(belly,44,82,89,49);
          g.Restore(clip);
        }
        g.DrawEllipse(edge,25,36,91,76);
        g.FillEllipse(dark,69,58,8,11);g.FillEllipse(dark,95,58,8,11);
        g.DrawArc(edge,81,68,11,8,10,160);
        g.DrawLine(edge,65,49,76,52);g.DrawLine(edge,96,52,105,48);
        Shape(g,Coral,new[]{new Point(58,78),new Point(40,73),new Point(42,88)},edge);
        using(var blush=new SolidBrush(C("E6593F"))){
          g.FillEllipse(blush,61,72,11,6);g.FillEllipse(blush,102,72,9,6);
        }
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
          Fish(g,0,0,sizes[i],true);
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
    internal bool Primary,Warn;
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
      Color b=Primary?(Warn?Art.C("AA3624"):Art.Sea):Color.White;
      if(hover && Enabled)b=Primary?ControlPaint.Dark(b,.1f):Art.Mint;
      if(!Enabled)b=Art.C("E6EEEB");
      Art.Box(g,b,Primary?b:Art.Rule,1,1,Width-3,Height-3,10*ScaleFactor);
      TextRenderer.DrawText(g,Text,Font,ClientRectangle,!Enabled?Art.Muted:Primary?Color.White:Art.Ink,
        TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix);
      if(Focused&&ShowFocusCues) ControlPaint.DrawFocusRectangle(g,Rectangle.Inflate(ClientRectangle,-6,-6));
    }
  }
}
