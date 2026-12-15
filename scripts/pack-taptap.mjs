// 打 TapTap H5 包：zip 根下只能有一个游戏文件夹，index.html 在该文件夹第一层（平台硬要求，
// 与直觉的平铺相反）。游戏本体仍是 src/index.html 单文件，这里只做搬运，不改一个字。
//
//   node scripts/pack-taptap.mjs            版本号取当天日期 V-YYYYMMDD
//   node scripts/pack-taptap.mjs v0.1.3     指定版本号
//
// 版本号本身由平台按上传日期生成，CLI 不传；这里的版本号只用来给 zip 起名，别与已上线或
// 审核中的版本撞车即可。游戏无内购、无广告，包里没有任何账号数据。
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const NAME = 'qtgame-spider'
const version = (process.argv[2] || `V-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`).trim()

const dist = join(ROOT, 'dist-taptap')
const game = join(dist, NAME)
rmSync(dist, { recursive: true, force: true })
mkdirSync(game, { recursive: true })
cpSync(join(ROOT, 'src/index.html'), join(game, 'index.html'))

const zip = join(ROOT, `${NAME}-taptap-${version}.zip`)
rmSync(zip, { force: true })
try {
  execFileSync('zip', ['-q', '-r', zip, NAME, '-x', '*.DS_Store'], { cwd: dist, stdio: 'inherit' })
} catch (e) {
  console.error(`zip 命令不可用（${e.message}），请手动：cd ${dist} && zip -r ../${NAME}-taptap-${version}.zip ${NAME}`)
  process.exit(1)
}

console.log(`包 → ${zip}`)
console.log(`  ${(statSync(zip).size / 1024).toFixed(0)} KB，根下只有一个 ${NAME}/ 文件夹`)
console.log(execFileSync('unzip', ['-l', zip]).toString().split('\n').slice(0, 6).join('\n'))
