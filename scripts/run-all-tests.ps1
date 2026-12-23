Set-Location "$PSScriptRoot\.."
npx vitest run tests/unit tests/integration
npx playwright test
