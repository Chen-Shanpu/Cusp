import React, { useEffect, useRef, useState } from 'react'
import { Check, PlugZap, ShieldCheck, Trash2, Undo2 } from 'lucide-react'
import { api } from './project.js'
import './providers.css'

export default function Providers({ agent, onChange, notify }) {
  const [current, setCurrent] = useState(agent)
  const [selected, setSelected] = useState('')
  const [model, setModel] = useState(null)
  const [key, setKey] = useState('')
  const [remove, setRemove] = useState(false)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)
  const task = useRef()
  useEffect(() => {
    if (agent?.providers) {
      setCurrent(agent)
      return
    }
    const ctl = new AbortController()
    api('status', {}, ctl.signal)
      .then(setCurrent)
      .catch((e) => {
        if (!ctl.signal.aborted) setMessage({ error: true, text: e.message })
      })
    return () => ctl.abort()
  }, [agent])
  useEffect(() => () => task.current?.abort(), [])
  const options = current?.providers || []
  const item = options.find((p) => p.id === (selected || current?.provider)) || options[0]
  if (!item) return <p role="status">{message?.text || '正在读取模型设置…'}</p>
  const local = item.id === 'codex'
  const personal = !!key.trim() || (item.hasKey && !remove)
  const shared = !personal && item.shared
  const id = shared ? item.defaultModel : (model ?? item.model)
  const ready = local || shared || personal
  function reset(provider) {
    setSelected(provider)
    setModel(null)
    setKey('')
    setRemove(false)
    setMessage(null)
  }
  async function run(action) {
    const ctl = (task.current = new AbortController())
    setBusy(action)
    setMessage(null)
    try {
      const body = { provider: item.id, model: id, apiKey: key.trim(), removeKey: remove }
      const result = await api(action, body, ctl.signal)
      if (ctl.signal.aborted) return
      if (action === 'model-save') {
        setCurrent(result)
        reset(result.provider)
        onChange?.(result)
        notify?.(remove ? '个人密钥已移除' : '模型设置已保存')
        setMessage({ text: result.label + ' · ' + result.detail })
      } else setMessage({ text: result.detail + ' 测试不会更改已保存的设置。' })
    } catch (e) {
      if (!ctl.signal.aborted) setMessage({ error: true, text: e.message })
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="providerBox">
      <label>
        AI 服务
        <select disabled={!!busy} value={item.id} onChange={(e) => reset(e.target.value)}>
          {options.map((p) => (
            <option value={p.id} key={p.id}>
              {p.label}
              {p.id === 'custom' ? ' · ' + p.host : ''}
            </option>
          ))}
        </select>
      </label>
      {local ? (
        <p>通过本机 Codex CLI 调用已登录的 ChatGPT 账户，使用该账户的额度。</p>
      ) : (
        <>
          <label>
            模型 ID
            <input
              disabled={!!busy || shared}
              value={id}
              maxLength={150}
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => {
                setModel(e.target.value)
                setMessage(null)
              }}
            />
          </label>
          <div className="providerKey">
            <label htmlFor="personalSecret">个人 API 密钥</label>
            {item.hasKey && (
              <button
                type="button"
                className={remove ? '' : 'red'}
                disabled={!!busy}
                onClick={() => {
                  setKey('')
                  setRemove(!remove)
                  setMessage(null)
                }}
              >
                {remove ? (
                  <>
                    <Undo2 />
                    撤销移除
                  </>
                ) : (
                  <>
                    <Trash2 />
                    移除密钥
                  </>
                )}
              </button>
            )}
          </div>
          <input
            id="personalSecret"
            disabled={!!busy || remove}
            type="password"
            autoComplete="new-password"
            value={key}
            maxLength={4096}
            onChange={(e) => {
              setKey(e.target.value)
              setMessage(null)
            }}
            placeholder={
              remove
                ? '保存后移除个人密钥'
                : item.hasKey
                  ? '已保存，留空保持不变'
                  : shared
                    ? '选填，当前使用站点共享密钥'
                    : '粘贴此服务的 API 密钥'
            }
          />
          <p>
            <ShieldCheck />
            {shared
              ? '共享额度由站点提供，使用指定模型。'
              : '个人密钥在服务器加密保存，费用计入你的 API 账户。'}
          </p>
        </>
      )}
      <p>
        提问时，项目源码、选区、近期对话、编译日志和附件会发给 <b>{local ? 'OpenAI' : item.host}</b>
        。测试只发送固定短消息，可能产生少量费用。
      </p>
      <div className="providerActions">
        {busy === 'model-test' ? (
          <button type="button" onClick={() => task.current?.abort()}>
            取消测试
          </button>
        ) : (
          <button
            type="button"
            disabled={!!busy || !ready || (!local && !id)}
            onClick={() => run('model-test')}
          >
            <PlugZap />
            测试连接
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={!!busy || (!local && !id) || (!ready && !remove)}
          onClick={() => run('model-save')}
        >
          <Check />
          {busy === 'model-save' ? '正在保存…' : '保存模型设置'}
        </button>
      </div>
      {message && (
        <p role="status" className={message.error ? 'red' : 'green'}>
          {message.text}
        </p>
      )}
    </div>
  )
}
