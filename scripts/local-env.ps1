function Initialize-LocalEnvironment {
    # Node's dotenv parser keeps PowerShell and the Node/Compose entry points consistent.
    # The local stack is a test environment, so it signs in with password mode and well-known
    # values rather than secrets. Missing ones are written to .env, where they can be changed.
    $script = @'
import { existsSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
const file = '.env'
const localDefaults = {
  SESSION_COOKIE_PASSWORD: 'local-development-session-cookie-password',
  ADMIN_PASSWORD: 'local-development-password',
  PASSWORD: 'local-development-password'
}
if (!existsSync(file)) {
  const local = Object.entries(localDefaults).map(([name, value]) => `${name}=${value}\n`).join('')
  writeFileSync(file, `AUTH_MODE=password\n${local}ENTRA_TENANT_ID=\nENTRA_CLIENT_ID=\nENTRA_CLIENT_SECRET=\nENTRA_REDIRECT_URI=http://localhost:3000/auth/entra/callback\nENTRA_POST_LOGOUT_REDIRECT_URI=http://localhost:3000/login\n`, { mode: 0o600 })
}
const values = parseEnv(readFileSync(file, 'utf8'))
for (const [name, value] of Object.entries(localDefaults)) {
  if (!values[name]) {
    values[name] = value
    appendFileSync(file, `\n${name}=${value}\n`)
  }
}
process.stdout.write(JSON.stringify(values))
'@
    $json = $script | & node --input-type=module
    if ($LASTEXITCODE -ne 0) {
        throw 'Could not load the local .env file.'
    }
    $values = $json | ConvertFrom-Json
    foreach ($property in $values.PSObject.Properties) {
        Set-Item -LiteralPath "Env:$($property.Name)" -Value $property.Value
    }
    if ($env:AUTH_MODE -eq 'entra') {
        foreach ($name in 'ENTRA_TENANT_ID', 'ENTRA_CLIENT_ID', 'ENTRA_CLIENT_SECRET') {
            if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name, 'Process'))) {
                throw "Set $name in the ignored local .env file before starting Entra authentication."
            }
        }
    }
}
