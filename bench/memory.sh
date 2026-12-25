#!/bin/bash
for s in now lp=1 lp=2 lp=3 lp=4 lookahead=8 lp=2:lookahead=8 lp=3:hierarchical-levels=3 preset=10 preset=10:lp=3 enable-tf=0 crf=12 crf=16 enable-variance-boost=0; do bun bench/memory.ts $1 $2 $3 $4 $5 $s; done
