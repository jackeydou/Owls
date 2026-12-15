#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// node:sqlite still prints an ExperimentalWarning on Node 22; it is stable enough for Owlto's store.
import '../dist/owlto.mjs'
