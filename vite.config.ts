import {defineConfig} from 'vite';

export default defineConfig({
  base: './',
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{name: 'react', test: /node_modules[\\/](?:react|react-dom|scheduler)[\\/]/}],
        },
      },
    },
  },
});
