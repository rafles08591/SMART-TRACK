import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' para que funcione dentro de la app (archivos locales, no un servidor)
export default defineConfig({ plugins: [react()], base: './', build: { target: 'es2019' } });
