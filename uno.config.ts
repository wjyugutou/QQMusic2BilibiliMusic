import { defineConfig, presetIcons, presetWind3, transformerDirectives } from 'unocss';

export default defineConfig({
  presets: [
    presetWind3(),
    presetIcons({
      scale: 1.1,
      extraProperties: {
        display: 'inline-block',
        'vertical-align': 'middle',
      },
    }),
  ],
  transformers: [transformerDirectives()],
  theme: {
    colors: {
      brand: {
        qq: '#12B76A',
        bili: '#FB7299',
        ai: '#6366F1',
      },
    },
  },
  shortcuts: {
    'glass-card':
      'bg-slate-900/75 backdrop-blur-md border border-slate-800/90 rounded-2xl shadow-lg shadow-black/20',
    'btn-base':
      'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
    'btn-primary':
      'btn-base bg-indigo-500 hover:bg-indigo-400 active:scale-[0.99] text-white px-4 py-2 text-sm shadow-sm shadow-indigo-500/25',
    'btn-secondary':
      'btn-base bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700/80 px-3.5 py-2 text-sm',
    'btn-ghost':
      'btn-base bg-transparent hover:bg-slate-800/80 text-slate-300 hover:text-white px-3 py-1.5 text-sm',
    'input-field':
      'w-full rounded-xl bg-slate-950/80 border border-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 outline-none px-3.5 py-2 text-sm text-slate-100 placeholder-slate-500 transition-colors',
  },
});
