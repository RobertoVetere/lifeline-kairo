// @ts-check
import { presepeEslint } from '@presepe/config/eslint'

// vendor/presepe is the framework copy: checked in the framework, never edited here
export default presepeEslint({ rootDir: import.meta.dirname, ignores: ['vendor/**'] })
