// Prints the directive table as sync.mjs would write it; used by the tests.
import { directiveTable } from './sync.mjs'
process.stdout.write(directiveTable())
