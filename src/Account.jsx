import { Wordmark, Print, ThemePicker } from './Theme'
import React, { useEffect, useState } from 'react'
import {
  ArrowRight,
  LoaderCircle,
  Eye,
  EyeOff,
  Check,
  Copy,
  UserRound,
  UserPlus,
  LogOut,
  KeyRound,
  X,
  ShieldCheck,
  ChevronRight,
  UsersRound,
  Monitor,
  Cloud,
  Settings2,
  SwatchBook,
  SlidersHorizontal,
} from 'lucide-react'
import { api } from './project'
import { Dialog, Icon, Pop } from './ui'
import Providers from './Providers'
import './account.css'

function Password({ name, label = '密码', existing = false, placeholder }) {
  const [see, toggle] = useState(false)
  return (
    <div className="pw">
      <label htmlFor={name}>{label}</label>
      <div>
        <input
          id={name}
          name={name}
          type={see ? 'text' : 'password'}
          autoComplete={existing ? 'current-password' : 'new-password'}
          placeholder={placeholder || (existing ? '请输入密码' : '15 至 128 个字符，可使用一整句话')}
          required
          minLength={existing ? 1 : 15}
          maxLength={128}
        />
        <Icon title={see ? '隐藏密码' : '显示密码'} onClick={() => toggle(!see)}>
          {see ? <EyeOff /> : <Eye />}
        </Icon>
      </div>
    </div>
  )
}
export function Access({ status, after, reauth }) {
  const params = new URLSearchParams(location.hash.slice(1))
  const initial = params.has('reset') ? 'reset' : status.setup || params.has('invite') ? 'register' : 'login'
  const [mode, set] = useState(reauth ? 'login' : initial),
    [busy, work] = useState(false),
    [error, err] = useState(''),
    [info, note] = useState('')
  const [token, code] = useState(params.get('invite') || params.get('reset') || '')
  useEffect(() => {
    if (location.hash) history.replaceState(null, '', location.pathname)
  }, [])
  const register = mode === 'register',
    login = mode === 'login'
  const heading = reauth
    ? '请重新登录'
    : login
      ? '欢迎回来'
      : register
        ? status.setup
          ? '创建管理员账号'
          : '接受邀请'
        : '设置新密码'
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    const data = Object.fromEntries(new FormData(e.target))
    if (!login && data.repeat !== data.password) return err('两次输入的密码不一致。')
    if (!login && !status.local && !token.trim()) return err('请输入有效的邀请或初始化凭证。')
    err('')
    work(true)
    try {
      const r = await api('auth-' + mode, { email: data.email, password: data.password, token: token.trim() })
      if (mode === 'reset') {
        set('login')
        code('')
        note('密码已更新，请用新密码登录。')
      } else await after(r.user)
    } catch (e) {
      err(e.message)
    } finally {
      work(false)
    }
  }
  return (
    <div className="app gate">
      <Print />
      <section className="entrance">
        <div className="gateTop">
          <div className="miniLogo">
            <Wordmark />
          </div>
          <ThemePicker login />
        </div>
        <div className="access">
          <h1>{heading}</h1>
          <p>
            {info ||
              (reauth
                ? '当前会话已过期。请使用原账号继续编辑。'
                : login
                  ? '登录 Cusp，继续写作。'
                  : register
                    ? status.setup
                      ? status.local
                        ? '在这台电脑上保存你的论文与模型设置。'
                        : '使用部署时生成的一次性凭证完成站点初始化。'
                      : '使用管理员发给你的邀请创建账号。'
                    : '重设后，旧会话将失效。')}
          </p>
          <form key={mode} onSubmit={submit}>
            {mode !== 'reset' && (
              <label>
                邮箱
                <input
                  type="email"
                  autoComplete="username"
                  name="email"
                  placeholder="name@example.com"
                  required
                  readOnly={!!reauth}
                  defaultValue={reauth?.email || ''}
                  maxLength={254}
                />
              </label>
            )}
            {!login && !(register && status.local) && (
              <label>
                {mode === 'reset' ? '重置凭证' : status.setup ? '初始化凭证' : '邀请码'}
                <input
                  type="password"
                  value={token}
                  required
                  onChange={(e) => code(e.target.value)}
                  placeholder={status.setup ? '见部署目录 private/setup_token' : '粘贴一次性凭证'}
                  autoComplete="off"
                />
              </label>
            )}
            <Password name="password" existing={login} label={login ? '密码' : '设置密码'} />
            {!login && <Password name="repeat" label="确认密码" placeholder="再次输入密码" />}
            {error && (
              <div role="alert" className="red">
                {error}
              </div>
            )}
            <button disabled={busy} className="primary accessButton">
              {busy ? (
                <LoaderCircle className="spin" />
              ) : (
                <>
                  {login ? '登录' : register ? '创建账号并进入' : '确认重置'}
                  <ArrowRight />
                </>
              )}
            </button>
          </form>
          {!reauth && !status.setup && (
            <div className="authLinks">
              {!status.local && login && (
                <button
                  onClick={() => {
                    set('register')
                    err('')
                    note('')
                  }}
                >
                  使用邀请码注册
                </button>
              )}
              {login ? (
                <button
                  onClick={() =>
                    note(
                      status.local
                        ? '关闭服务后可在本机用管理员恢复命令重设密码，操作见使用说明。'
                        : '请联系站点管理员获取一次性密码重置链接。',
                    )
                  }
                >
                  忘记密码？
                </button>
              ) : (
                <button
                  onClick={() => {
                    set('login')
                    err('')
                    note('')
                    code('')
                  }}
                >
                  返回登录
                </button>
              )}
            </div>
          )}
          <div className="deployment">
            {status.local ? (
              <>
                <Monitor /> 本机个人版
              </>
            ) : (
              <>
                <Cloud /> 团队版 · 邀请制
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
export function AccountButton({ d }) {
  const { user } = d
  return (
    <Pop
      className="accountMenu"
      title="账号菜单"
      buttonClass="avatar"
      align="right"
      label={user.email[0].toUpperCase()}
    >
      <h5>{user.email}</h5>
      <hr />
      <button onClick={() => d.setDialog('models')}>
        <SlidersHorizontal />
        模型设置
      </button>
      <button onClick={() => d.setDialog('appearance')}>
        <SwatchBook />
        外观主题
      </button>
      <button onClick={() => d.setDialog('account')}>
        <KeyRound />
        修改密码
      </button>
      {user.admin && !d.local && (
        <button onClick={() => d.setDialog('members')}>
          <UsersRound />
          成员与邀请
        </button>
      )}
      <hr />
      <button
        onClick={() =>
          d.run(async () => {
            await d.store.flush()
            await api('auth-logout')
            location.reload()
          })
        }
      >
        <LogOut />
        退出登录
      </button>
    </Pop>
  )
}
export function AccountPanel({ d, type }) {
  const [users, set] = useState([]),
    [pending, busy] = useState(false),
    [msg, tell] = useState(''),
    [error, err] = useState(''),
    [link, issue] = useState(),
    [copied, copy] = useState(false)
  const run = async (fn) => {
    if (pending) return
    tell('')
    err('')
    busy(true)
    try {
      await fn()
    } catch (e) {
      err(e.message)
    } finally {
      busy(false)
    }
  }
  const load = async () => set((await api('auth-users')).users)
  useEffect(() => {
    if (type !== 'members') return
    run(load)
    const refresh = () => {
      if (document.visibilityState === 'visible') load().catch((e) => err(e.message))
    }
    const timer = setInterval(refresh, 6500)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [type])
  async function getLink(u) {
    const r = await api(u ? 'auth-recover' : 'auth-invite', u ? { id: u.id } : {})
    copy(false)
    issue({
      title: u ? '重置 ' + u.email + ' 的密码' : '邀请新成员',
      url: location.origin + '/#' + (u ? 'reset' : 'invite') + '=' + r.token,
      time: r.expiresAt,
    })
  }
  return (
    <Dialog
      title={type === 'models' ? '模型设置' : type === 'members' ? '成员与邀请' : '修改密码'}
      close={d.close}
    >
      {type === 'models' ? (
        <Providers agent={d.agent} onChange={d.setAgent} notify={d.notify} />
      ) : type === 'members' ? (
        <>
          <p>每个账号独立保存项目和模型设置。请将一次性链接私下交给指定收件人。</p>
          <div className="row">
            <button className="primary" disabled={pending} onClick={() => run(() => getLink())}>
              <UserPlus />
              生成邀请链接
            </button>
            <span className="spacer" />
            <button disabled={pending} onClick={() => run(load)}>
              刷新列表
            </button>
          </div>
          {link && (
            <div className="invite">
              <strong>{link.title}</strong>
              <input readOnly value={link.url} onClick={(e) => e.target.select()} />
              <div className="row">
                <small>{new Date(link.time).toLocaleString()} 到期</small>
                <span className="spacer" />
                <button
                  onClick={() =>
                    run(async () => {
                      await navigator.clipboard.writeText(link.url)
                      copy(true)
                    })
                  }
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? '已复制' : '复制链接'}
                </button>
              </div>
            </div>
          )}
          {users.map((u) => (
            <div key={u.id} className="member row">
              <span title={u.email}>{u.email}</span>
              {u.admin ? (
                <small>管理员</small>
              ) : (
                <>
                  <button disabled={u.disabled || pending} onClick={() => run(() => getLink(u))}>
                    重置链接
                  </button>
                  <button
                    className={u.disabled ? 'green' : 'red'}
                    disabled={pending}
                    onClick={() =>
                      run(async () => {
                        await api('auth-disable', { id: u.id, disabled: !u.disabled })
                        issue()
                        await load()
                      })
                    }
                  >
                    {u.disabled ? '启用' : '停用'}
                  </button>
                </>
              )}
            </div>
          ))}
        </>
      ) : (
        <form
          className="security"
          onSubmit={(e) => {
            e.preventDefault()
            const form = e.target,
              data = Object.fromEntries(new FormData(form))
            run(async () => {
              if (data.password !== data.repeat) throw Error('两次输入的密码不一致。')
              await api('auth-change', { password: data.password, oldPassword: data.oldPassword })
              form.reset()
              tell('密码已更新，其他会话已退出。')
            })
          }}
        >
          <p>{d.user.email}</p>
          <Password name="oldPassword" label="当前密码" existing />
          <Password name="password" label="新密码" />
          <Password name="repeat" label="确认新密码" placeholder="再次输入新密码" />
          <footer>
            <button disabled={pending} className="primary">
              更新密码
            </button>
          </footer>
        </form>
      )}
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
      {msg && <p className="green">{msg}</p>}
    </Dialog>
  )
}
