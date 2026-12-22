export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { validateProductionSecurityEnv } = await import('./lib/env');
    validateProductionSecurityEnv();
  }
}
