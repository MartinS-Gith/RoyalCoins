/* Ayudas para probar con node --test los motores del navegador (IIFE que exponen window.RTxxx)
   y los datos generados en data/herramientas/. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Ejecuta un .js del navegador en un contexto aislado y devuelve window[global]. */
export function cargarMotor(rutaRelativa, global, extras = {}) {
    const codigo = fs.readFileSync(path.join(RAIZ, rutaRelativa), 'utf8');
    const ctx = vm.createContext({ window: { ...extras }, console });
    vm.runInContext(codigo, ctx, { filename: rutaRelativa });
    if (!ctx.window[global]) throw new Error(rutaRelativa + ' no expuso window.' + global);
    return ctx.window[global];
}

/** Lee data/herramientas/<nombre>.json */
export function leerDatos(nombre) {
    return JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'herramientas', nombre + '.json'), 'utf8'));
}
