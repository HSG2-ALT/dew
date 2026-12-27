param($exe,$ico)
Add-Type @"
using System;using System.IO;using System.Runtime.InteropServices;
public class Ico{[DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern IntPtr BeginUpdateResource(string f,bool d);[DllImport("kernel32.dll",SetLastError=true)]static extern bool UpdateResource(IntPtr h,IntPtr t,IntPtr n,ushort l,byte[] d,uint c);[DllImport("kernel32.dll",SetLastError=true)]static extern bool EndUpdateResource(IntPtr h,bool d);
public static bool Set(string exe,string ico){var b=File.ReadAllBytes(ico);int len=BitConverter.ToInt32(b,14),off=BitConverter.ToInt32(b,18);var img=new byte[len];Array.Copy(b,off,img,0,len);var g=new byte[20];Array.Copy(b,0,g,0,18);g[18]=1;g[19]=0;var h=BeginUpdateResource(exe,false);if(h==IntPtr.Zero)return false;return UpdateResource(h,(IntPtr)3,(IntPtr)1,0,img,(uint)len)&UpdateResource(h,(IntPtr)14,(IntPtr)1,0,g,20)&EndUpdateResource(h,false);}}
"@
"icon set: $([Ico]::Set($exe,$ico))"
