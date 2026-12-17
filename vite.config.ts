import { defineConfig } from 'vite'
export default defineConfig({
  build:{
    // Rapier compat includes its entire WASM binary as a single 2 MB module.
    // Keep it and Three separately reusable when the small game bundle changes.
    chunkSizeWarningLimit:2060,
    rolldownOptions:{output:{codeSplitting:{groups:[
      {name:'physics',test:/node_modules\/@dimforge/},
      {name:'renderer',test:/node_modules\/three/}
    ]}}}
  }
})
