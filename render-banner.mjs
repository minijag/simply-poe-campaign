import {chromium} from 'playwright'
import {pathToFileURL} from 'node:url'
const b=await chromium.launch({channel:'chrome'})
const p=await b.newPage({viewport:{width:2980,height:1040}})
await p.goto(pathToFileURL(process.argv[2]).href)
await p.addStyleTag({content:`
html,body {margin:0!important;background:#080b11!important;overflow:hidden!important}
img {position: absolute!important;left:1024px!important;top:-85px!important;margin:0!important;width:2560px!important;height:1440px!important;max-width:none!important;max-height:none!important;mask-image:linear-gradient(to right,transparent,black 21%)}
`})
await p.screenshot({path:'public/hero.png'})
await b.close()
