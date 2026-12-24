"""The wordmark as outlines for index.html, so that the first thing on the screen needs no font. Prints the path; the letters stand on y = 700.
usage: word.py"""
import os
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
f=TTFont(os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../assets/fonts/BarlowCondensed-SemiBold.woff2')); gs=f.getGlyphSet(); cm=f.getBestCmap(); P=SVGPathPen(gs,ntos=lambda v:str(round(v))); x=0
KERN={'LA':26,'AS':-23}      # as in the font
for i,c in enumerate('VERGLAS'): g=cm[ord(c)]; gs[g].draw(TransformPen(P,(1,0,0,-1,x,700))); x+=gs[g].width+KERN.get('VERGLAS'[i:i+2],0)+18
print(P.getCommands())
