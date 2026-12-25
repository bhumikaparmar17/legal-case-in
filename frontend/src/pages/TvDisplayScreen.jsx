import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Scale, Clock, Calendar, Maximize, Minimize, ArrowLeft,
  AlertCircle, Users, BellRing, Sparkles, MapPin, Phone,
  ShieldCheck, CheckCircle2, Briefcase, Flame, Volume2, VolumeX, Globe
} from 'lucide-react'
import { useOfficeProfile } from '../hooks/useOfficeProfile.js'
import { getCases, getWaitingList, getAnnouncements, onStorageUpdate } from '../services/storageService.js'
import { api } from '../services/api.js'
import {
  SUPPORTED_LANGUAGES, DEFAULT_LANGUAGES, voiceQueue, getLanguageAvailability
} from '../utils/voiceAnnouncer.js'
import { transliterateToBengali } from '../utils/bengaliTransliterate.js'
import './TvDisplayScreen.css'

/**
 * Assigns fixed daily token numbers (1, 2, 3...) matching Waiting List SL NO.
 * before filtering out Completed entries so earlier completions never shift later tokens.
 */
function buildTokenizedDailyQueue(rawList, todayStr) {
  const sorted = [...rawList]
    .sort((a, b) => {
      const na = parseInt(String(a.id || '').replace(/\D/g, ''), 10) || 0
      const nb = parseInt(String(b.id || '').replace(/\D/g, ''), 10) || 0
      return na - nb
    })
    .filter((w) => {
      const itemDate = w.date || w.queueDate || ''
      return !(w.status === 'Completed' && itemDate && itemDate !== todayStr)
    })

  return sorted.map((item, idx) => ({
    ...item,
    tokenNo: idx + 1,
  }))
}

function detectSpeechLang(text) {
  const s = String(text || '')
  if (/[\u0980-\u09FF]/.test(s)) return 'bn-IN'
  if (/[\u0900-\u097F]/.test(s)) return 'hi-IN'
  if (/[\u0A80-\u0AFF]/.test(s)) return 'gu-IN'
  if (/[\u0B00-\u0B7F]/.test(s)) return 'or-IN'
  return 'en-IN'
}

function normalizeTextSegment(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  // Convert predominantly ALL-CAPS text so TTS reads words naturally instead of spelling acronyms
  const letters = s.replace(/[^A-Za-z]/g, '')
  const upperCount = (s.match(/[A-Z]/g) || []).length
  if (letters.length >= 6 && upperCount / letters.length > 0.7) {
    s = s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase())
  }
  s = s
    .replace(/\bAdv\.\s*/gi, 'Advocate ')
    .replace(/\bDr\.\s*/gi, 'Doctor ')
    .replace(/\bMr\.\s*/gi, 'Mister ')
    .replace(/\bMrs\.\s*/gi, 'Missus ')
    .replace(/\bNo\.\s*/gi, 'Number ')
    .replace(/\bDt\.\s*/gi, 'Date ')
    .replace(/\s*&\s*/g, ' and ')
    .replace(/\s*\/\s*/g, ', ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  return s
}

function normalizeNoticeForSpeech(headline, body) {
  const h = normalizeTextSegment(headline)
  const b = normalizeTextSegment(body)
  if (h && b) {
    const endsWithPunct = /[.!?।]$/.test(h)
    return `${h}${endsWithPunct ? '' : '.'} ${b}`
  }
  return h || b
}

function splitLongSpeechText(text, maxLen = 200) {
  const clean = String(text || '').trim()
  if (!clean) return []
  if (clean.length <= maxLen) return [clean]
  const sentences = clean.split(/(?<=[.!?।])\s+/).filter(Boolean)
  const chunks = []
  let buf = ''
  for (const sent of sentences) {
    if (buf && (buf.length + 1 + sent.length) > maxLen) {
      chunks.push(buf)
      buf = sent
    } else {
      buf = buf ? `${buf} ${sent}` : sent
    }
  }
  if (buf) chunks.push(buf)
  return chunks.length > 0 ? chunks : [clean]
}

function pickBestVoice(langCode, voices) {
  if (!voices || voices.length === 0) return null
  const exact = String(langCode || 'en-IN').toLowerCase()
  const prefix = exact.split('-')[0]
  const candidates = voices.filter((v) => {
    const vl = (v.lang || '').toLowerCase()
    return vl === exact || vl.startsWith(prefix)
  })
  if (candidates.length === 0) return null
  const score = (v) => {
    let sc = 0
    const vl = (v.lang || '').toLowerCase()
    const vn = (v.name || '').toLowerCase()
    if (vl === exact) sc += 50
    if (/natural|neural/.test(vn)) sc += 45
    if (/google/.test(vn)) sc += 40
    if (/neerja|swara|madhur|heera|ravi|kalpana|hemant|tanishaa|bashkar/.test(vn)) sc += 20
    if (/india|indian/.test(vn)) sc += 15
    if (v.localService) sc += 5
    return sc
  }
  return candidates.sort((a, b) => score(b) - score(a))[0]
}

// Soft ambient instrumental MP3 for the 7.5s gap between announcements
const GAP_MUSIC_SRC = '/audio/gap-music.mp3'
const GAP_MUSIC_TARGET_VOLUME = 0.35
let gapAudioEl = null
let gapFadeTimer = null

function clearGapFade() {
  if (gapFadeTimer) {
    clearInterval(gapFadeTimer)
    gapFadeTimer = null
  }
}

function getGapAudio() {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null
  if (!gapAudioEl) {
    gapAudioEl = new Audio(GAP_MUSIC_SRC)
    gapAudioEl.loop = true
    gapAudioEl.preload = 'auto'
    gapAudioEl.volume = 0
  }
  return gapAudioEl
}

function stopGapMusic() {
  clearGapFade()
  if (!gapAudioEl) return
  try {
    if (gapAudioEl.paused) {
      gapAudioEl.volume = 0
      return
    }
    const startVol = gapAudioEl.volume
    if (startVol <= 0.01) {
      gapAudioEl.volume = 0
      gapAudioEl.pause()
      return
    }
    const steps = 8
    const stepMs = 35
    let step = 0
    gapFadeTimer = setInterval(() => {
      step += 1
      const nextVol = Math.max(0, startVol * (1 - step / steps))
      if (gapAudioEl) gapAudioEl.volume = nextVol
      if (step >= steps) {
        clearGapFade()
        if (gapAudioEl) {
          gapAudioEl.volume = 0
          gapAudioEl.pause()
        }
      }
    }, stepMs)
  } catch {
    // Ignore audio pause errors gracefully
  }
}

function startGapMusic() {
  const audio = getGapAudio()
  if (!audio) return
  clearGapFade()
  try {
    audio.volume = 0
    const playPromise = audio.play()
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Ignore autoplay restrictions gracefully
      })
    }
    const steps = 10
    const stepMs = 40
    let step = 0
    gapFadeTimer = setInterval(() => {
      step += 1
      const nextVol = Math.min(GAP_MUSIC_TARGET_VOLUME, (GAP_MUSIC_TARGET_VOLUME * step) / steps)
      if (gapAudioEl) gapAudioEl.volume = nextVol
      if (step >= steps) {
        clearGapFade()
      }
    }, stepMs)
  } catch {
    // Ignore autoplay restrictions gracefully
  }
}

const TV_DISPLAY_LANG_KEY = 'legalcase_tv_display_lang'

const TV_UI_TEXT = {
  bn: {
    advocateName: 'অনুপম মাইতি',
    advocateRole: 'অ্যাডভোকেট হাইকোর্ট, কাঁথি কোর্ট ও জেলা জজ কোর্ট',
    advocateChamber: 'কাঁথি কোর্ট চেম্বার ও রামনগর অফিস',
    defaultFallbackText:
      'অ্যাডভোকেট অনুপম মাইতি চেম্বারে স্বাগতম। পরামর্শের সময় প্রস্তুত হওয়া পর্যন্ত অনুগ্রহ করে অপেক্ষা করুন।',
    fullscreenTv: 'ফুলস্ক্রিন টিভি',
    exitTv: 'টিভি বন্ধ করুন',
    chamberProfile: 'চেম্বার প্রোফাইল',
    urgentNotice: 'জরুরি বিজ্ঞপ্তি',
    chamberNotice: 'চেম্বার বিজ্ঞপ্তি',
    today: 'আজ',
    noticeOf: (curr, total) => `বিজ্ঞপ্তি ${curr} / ${total}`,
    successfulCases: 'অফিসের সফল মামলা',
    welcomeBannerHeadline: 'অ্যাডভোকেট অনুপম মাইতি চেম্বারে স্বাগতম',
    welcomeBannerText: (casesCount) =>
      `অ্যাডভোকেট হাইকোর্ট, কাঁথি কোর্ট ও জেলা জজ কোর্ট — ১৫ বছরের বেশি আইনি অভিজ্ঞতা এবং ${casesCount.toLocaleString('en-IN')}টি সফল মামলা পরিচালিত।`,
    emergencyHeading: 'জরুরি পরামর্শ',
    emergencySub: 'তাৎক্ষণিক অগ্রাধিকার চেম্বার পরামর্শ',
    urgentBadge: (n) => `${n} জন জরুরি`,
    conferenceHeading: 'সাধারণ চেম্বার পরামর্শ',
    conferenceSub: 'নির্ধারিত চেম্বার পরামর্শ ও সাক্ষাৎ',
    clientsInChamber: (n) => `${n} জন অপেক্ষমাণ`,
    inConsultation: '🟢 চেম্বারের ভেতরে',
    inProgressNext: '🔴 চলছে / পরবর্তী',
    priorityQueue: '⚡ অগ্রাধিকার তালিকা',
    nextInLine: '🟢 পরবর্তী সিরিয়াল',
    position: (token) => `সিরিয়াল #${token}`,
    immediate: 'তাৎক্ষণিক',
    scheduled: 'নির্ধারিত',
    emergencyMatter: 'জরুরি আইনি পরামর্শ',
    chamberConsultation: 'চেম্বার আইনি পরামর্শ',
    welcomeTitle: 'চেম্বারে স্বাগতম',
    welcomeDesc:
      'বর্তমানে কোনো পরামর্শের লাইন নেই। অ্যাডভোকেট অনুপম মাইতির সাথে সাক্ষাতের সময় নির্ধারণ করতে অনুগ্রহ করে রিসেপশন ডেস্কে যোগাযোগ করুন।',
    receptionReady: 'রিসেপশন কিউ সক্রিয় ও প্রস্তুত',
    advocateConsole: 'অ্যাডভোকেট কনসোল',
    todayHearings: (n) => `আজকের কোর্ট শুনানি: ${n}টি তালিকাভুক্ত`,
    audioOn: 'অডিও চালু',
    enableAudio: 'অডিও চালু করুন',
    liveSync: 'লাইভ সিঙ্ক সক্রিয়',
    screenToggleTitle: 'টিভি স্ক্রিনের ভাষা পরিবর্তন করুন (বাংলা / English)',
  },
  en: {
    advocateName: 'ANUPAM MAITY',
    advocateRole: 'Advocate High Court, Contai Court & District Judges Court',
    advocateChamber: 'Contai Court Chambers & Ramnagar Office',
    defaultFallbackText:
      'Welcome to Advocate Anupam Maity Chambers. Please wait comfortably while consultation slots are prepared.',
    fullscreenTv: 'Fullscreen TV',
    exitTv: 'Exit TV',
    chamberProfile: 'Chamber Profile',
    urgentNotice: 'Urgent Notice',
    chamberNotice: 'Chamber Notice',
    today: 'Today',
    noticeOf: (curr, total) => `Notice ${curr} of ${total}`,
    successfulCases: 'Office Successful Cases',
    welcomeBannerHeadline: 'Welcome to Advocate Anupam Maity Chambers',
    welcomeBannerText: (casesCount) =>
      `Advocate High Court, Contai Court & District Judges Court — Serving clients with over 15 years of legal experience and ${casesCount.toLocaleString('en-IN')} successful cases handled.`,
    emergencyHeading: 'Emergency Consultancy',
    emergencySub: 'Immediate Priority Chamber Consultations',
    urgentBadge: (n) => `${n} ${n === 1 ? 'Client' : 'Clients'} Urgent`,
    conferenceHeading: 'Conference Consultancy',
    conferenceSub: 'Scheduled Chamber Consultations & Regular Appointments',
    clientsInChamber: (n) => `${n} ${n === 1 ? 'Client' : 'Clients'} In Chamber`,
    inConsultation: '🟢 In Consultation',
    inProgressNext: '🔴 In Progress / Next',
    priorityQueue: '⚡ Priority Queue',
    nextInLine: '🟢 Next In Line',
    position: (token) => `Position #${token}`,
    immediate: 'Immediate',
    scheduled: 'Scheduled',
    emergencyMatter: 'Emergency Legal Matter',
    chamberConsultation: 'Chamber Legal Consultation',
    welcomeTitle: 'Welcome to Chambers',
    welcomeDesc:
      'All consultation queues are currently clear. Please contact the front desk or receptionist to schedule your consultation slot with Advocate Anupam Maity.',
    receptionReady: 'Reception Queue Active & Ready',
    advocateConsole: 'Advocate Console',
    todayHearings: (n) => `Today's Court Hearings: ${n} Listed`,
    audioOn: 'Audio On',
    enableAudio: 'Enable Audio',
    liveSync: 'Real-time Live Sync Active',
    screenToggleTitle: 'Switch TV Screen Language (বাংলা / English)',
  },
}

export default function TvDisplayScreen() {
  const navigate = useNavigate()
  const office = useOfficeProfile()
  const [cases, setCases] = useState(() => getCases())
  const [waitingList, setWaitingList] = useState(() => getWaitingList())
  const [now, setNow] = useState(new Date())
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement))
  const [displayLang, setDisplayLang] = useState(() => {
    try {
      const saved = localStorage.getItem(TV_DISPLAY_LANG_KEY)
      return saved === 'en' ? 'en' : 'bn'
    } catch {
      return 'bn'
    }
  })
  const t = TV_UI_TEXT[displayLang] || TV_UI_TEXT.bn
  const toDisplayText = (val) => (displayLang === 'bn' ? transliterateToBengali(val) : val)

  const toggleDisplayLang = () => {
    setDisplayLang((prev) => {
      const next = prev === 'bn' ? 'en' : 'bn'
      try {
        localStorage.setItem(TV_DISPLAY_LANG_KEY, next)
      } catch {
        // ignore
      }
      return next
    })
  }

  // Multilingual Voice Announcement State (persisted across refresh)
  const [audioEnabled, setAudioEnabled] = useState(() => {
    try {
      return localStorage.getItem('legalcase_tv_audio_enabled') !== 'false'
    } catch {
      return true
    }
  })
  const [selectedLangs, setSelectedLangs] = useState(() => {
    try {
      const saved = localStorage.getItem('legalcase_tv_langs')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch {
      // ignore
    }
    return DEFAULT_LANGUAGES
  })
  const [showLangMenu, setShowLangMenu] = useState(false)
  const [voiceAvail, setVoiceAvail] = useState(() => getLanguageAvailability())
  const [voiceWarning, setVoiceWarning] = useState('')

  const audioEnabledRef = useRef(audioEnabled)
  const selectedLangsRef = useRef(selectedLangs)
  const prevStatusesRef = useRef(null)
  const lastRecallTsRef = useRef(Date.now())
  const lastCallTsRef = useRef(Date.now())
  const lastAnnouncedRef = useRef({ id: null, ts: 0 })
  const announcedClientIdsRef = useRef(new Set())
  const pendingAnnounceRef = useRef(null)
  const emergencyListRef = useRef(null)
  const conferenceListRef = useRef(null)
  const hoveredListRef = useRef({ emergency: false, conference: false })
  const isNoticeSpeakingRef = useRef(false)
  const deferredClientCallsRef = useRef([])
  const remainingIdleItemsRef = useRef([])
  const activeUtteranceRef = useRef(null)
  const lastNoticeSpokenRef = useRef({ key: '', ts: 0 })
  const successfulCasesRef = useRef(0)
  const idleStepRef = useRef(0)
  const sortedAnnouncementsRef = useRef([])
  const waitingListRef = useRef([])
  const recentlyCompletedRef = useRef(new Map())
  const [overviewTotalCases, setOverviewTotalCases] = useState(0)
  const [activeSpotlight, setActiveSpotlight] = useState(null)
  const spotlightTimerRef = useRef(null)

  useEffect(() => {
    return () => {
      if (spotlightTimerRef.current) clearTimeout(spotlightTimerRef.current)
    }
  }, [])

  useEffect(() => { audioEnabledRef.current = audioEnabled }, [audioEnabled])
  useEffect(() => { selectedLangsRef.current = selectedLangs }, [selectedLangs])
  useEffect(() => { waitingListRef.current = waitingList }, [waitingList])

  // Refresh installed voices list when browser finishes loading voices
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const updateVoices = () => setVoiceAvail(getLanguageAvailability())
    updateVoices()
    window.speechSynthesis.addEventListener?.('voiceschanged', updateVoices)
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', updateVoices)
  }, [])

  // Helper to announce a called ('In Consultation') client with their next waiting client
  const announceClientCall = useCallback((calledItem, fullList, { force = false } = {}) => {
    if (!audioEnabledRef.current) return
    if (!calledItem || calledItem.status !== 'In Consultation') return
    if (Array.isArray(fullList)) {
      const currentEntry = fullList.find((w) => String(w.id) === String(calledItem.id))
      if (currentEntry && currentEntry.status !== 'In Consultation') return
    }
    // If TV Display tab is currently in background, defer announcement until user switches to this tab
    if (typeof document !== 'undefined' && document.hidden) {
      pendingAnnounceRef.current = { calledItem, fullList }
      return
    }
    const nowTs = Date.now()
    if (!force && announcedClientIdsRef.current.has(String(calledItem.id))) {
      return
    }
    if (!force && String(lastAnnouncedRef.current.id) === String(calledItem.id) && nowTs - lastAnnouncedRef.current.ts < 2500) {
      return
    }
    pendingAnnounceRef.current = null
    stopGapMusic()
    const todayDateStr = new Date().toISOString().split('T')[0]
    const tokenizedQueue = buildTokenizedDailyQueue(fullList, todayDateStr)
    const active = tokenizedQueue.filter((w) => w.status === 'Waiting' || w.status === 'In Consultation')
    const isEmergency = calledItem.consultancyType === 'Emergency'
    const queueList = active.filter((w) =>
      isEmergency ? w.consultancyType === 'Emergency' : w.consultancyType !== 'Emergency'
    )
    const idx = queueList.findIndex((w) => String(w.id) === String(calledItem.id))
    if (idx === -1) return

    const calledWithToken = queueList[idx]
    const currentToken = String(calledWithToken.tokenNo)
    const currentClientName = calledItem.clientName || calledItem.name || ''

    // Find next eligible Waiting client in the same queue
    let nextIdx = queueList.findIndex((w, i) => i > idx && w.status === 'Waiting')
    if (nextIdx === -1) {
      nextIdx = queueList.findIndex((w, i) => i !== idx && w.status === 'Waiting')
    }
    const nextItem = nextIdx !== -1 ? queueList[nextIdx] : null

    lastAnnouncedRef.current = { id: calledItem.id, ts: nowTs }

    // Wait for the currently speaking notice to finish, then announce client and resume remaining notices
    if (isNoticeSpeakingRef.current) {
      const alreadyQueued = deferredClientCallsRef.current.some(
        (c) => String(c.calledItem.id) === String(calledItem.id)
      )
      if (!alreadyQueued) {
        deferredClientCallsRef.current.push({ calledItem, fullList, force })
      }
      return
    }

    announcedClientIdsRef.current.add(String(calledItem.id))

    // Trigger list-area-only MS Word style animated spotlight popup
    if (spotlightTimerRef.current) clearTimeout(spotlightTimerRef.current)
    setActiveSpotlight({
      key: `${calledItem.id}-${Date.now()}`,
      tokenNo: currentToken,
      clientName: currentClientName,
      purpose: calledItem.purpose || calledItem.address || '',
      isEmergency,
      nextToken: nextItem ? String(nextItem.tokenNo) : null,
      nextClientName: nextItem ? (nextItem.clientName || nextItem.name || '') : null,
    })
    spotlightTimerRef.current = setTimeout(() => {
      setActiveSpotlight(null)
      spotlightTimerRef.current = null
    }, 8000)

    voiceQueue.enqueueCall({
      clientId: calledItem.id,
      currentToken,
      currentClientName,
      nextToken: nextItem ? String(nextItem.tokenNo) : null,
      nextClientName: nextItem ? (nextItem.clientName || nextItem.name) : null,
      languages: selectedLangsRef.current,
      repetitions: 1,
      onUnavailable: (missingCodes) => {
        // Silent fallback when Bengali is unavailable and Hindi/English are still playable
        const remaining = (selectedLangsRef.current || []).filter((c) => !missingCodes.includes(c))
        if (remaining.length === 0) {
          const names = missingCodes.map((c) => SUPPORTED_LANGUAGES.find((l) => l.code === c)?.label || c).join(', ')
          setVoiceWarning(`Voice unavailable on this browser for: ${names}`)
          setTimeout(() => setVoiceWarning(''), 5000)
        }
      },
      onBlocked: () => {
        // Browser autoplay blocked speech before first click on this tab; keep pending until click
        pendingAnnounceRef.current = { calledItem, fullList }
        lastAnnouncedRef.current = { id: null, ts: 0 }
        setVoiceWarning('🔊 Click anywhere on TV screen to play voice announcement')
      },
    })
  }, [])

  // Process queue transitions without announcing stale/initial clients
  const processQueueTransitions = useCallback((newList) => {
    if (!Array.isArray(newList)) return

    if (prevStatusesRef.current === null) {
      // First load: record existing statuses without announcing
      const initMap = new Map()
      newList.forEach((w) => initMap.set(String(w.id), w.status))
      prevStatusesRef.current = initMap
      return
    }

    const prevMap = prevStatusesRef.current
    const nextMap = new Map()

    newList.forEach((item) => {
      const idStr = String(item.id)
      const prevStatus = prevMap.get(idStr)
      nextMap.set(idStr, item.status)

      // Trigger ONLY when transitioning into 'In Consultation' (never on Completed or initial Waiting add)
      if (item.status === 'In Consultation' && prevStatus !== undefined && prevStatus !== 'In Consultation') {
        const completedAt = recentlyCompletedRef.current.get(idStr) || 0
        const isStalePollBounce = prevStatus === 'Completed' && (Date.now() - completedAt) < 8000
        if (!isStalePollBounce) {
          recentlyCompletedRef.current.delete(idStr)
          announceClientCall(item, newList)
        }
      }

      // Cancel pending/deferred announcements if client is no longer In Consultation (e.g. Completed)
      if (item.status !== 'In Consultation') {
        announcedClientIdsRef.current.delete(idStr)
        if (item.status === 'Completed' && prevStatus !== 'Completed') {
          recentlyCompletedRef.current.set(idStr, Date.now())
        }
        if (prevStatus === 'In Consultation' || item.status === 'Completed') {
          voiceQueue.cancelClient(item.id)
          deferredClientCallsRef.current = deferredClientCallsRef.current.filter(
            (c) => String(c.calledItem?.id) !== idStr
          )
          if (pendingAnnounceRef.current && String(pendingAnnounceRef.current.calledItem?.id) === idStr) {
            pendingAnnounceRef.current = null
          }
        }
      }
    })

    // Cancel pending/deferred announcements for deleted entries
    prevMap.forEach((prevStatus, idStr) => {
      if (!nextMap.has(idStr)) {
        announcedClientIdsRef.current.delete(idStr)
      }
      if (!nextMap.has(idStr) && prevStatus === 'In Consultation') {
        voiceQueue.cancelClient(idStr)
        deferredClientCallsRef.current = deferredClientCallsRef.current.filter(
          (c) => String(c.calledItem?.id) !== idStr
        )
        if (pendingAnnounceRef.current && String(pendingAnnounceRef.current.calledItem?.id) === idStr) {
          pendingAnnounceRef.current = null
        }
      }
    })

    prevStatusesRef.current = nextMap
  }, [announceClientCall])

  // Check intentional recall trigger or recent call event from Advocate Console
  const checkRecallTrigger = useCallback((currentList) => {
    try {
      const raw = localStorage.getItem('legalcase_tv_recall')
      if (raw) {
        const data = JSON.parse(raw)
        if (data && data.ts && data.ts > lastRecallTsRef.current) {
          lastRecallTsRef.current = data.ts
          const target = currentList.find((w) => String(w.id) === String(data.id) && w.status === 'In Consultation')
          if (target) {
            announcedClientIdsRef.current.delete(String(target.id))
            announceClientCall(target, currentList, { force: true })
          }
        }
      }

      const callRaw = localStorage.getItem('legalcase_tv_call_event')
      if (callRaw) {
        const callData = JSON.parse(callRaw)
        if (callData && callData.ts && callData.ts > lastCallTsRef.current) {
          lastCallTsRef.current = callData.ts
          const target = currentList.find((w) => String(w.id) === String(callData.id) && w.status === 'In Consultation')
          if (target) {
            announceClientCall(target, currentList)
          }
        }
      }

      // Cross-device Recall check via backend recalledAt timestamp
      if (Array.isArray(currentList)) {
        const remoteRecalled = currentList.find(
          (w) => w.status === 'In Consultation' && w.recalledAt && w.recalledAt > lastRecallTsRef.current
        )
        if (remoteRecalled) {
          lastRecallTsRef.current = remoteRecalled.recalledAt
          announcedClientIdsRef.current.delete(String(remoteRecalled.id))
          announceClientCall(remoteRecalled, currentList, { force: true })
        }
      }
    } catch {
      // ignore
    }
  }, [announceClientCall])

  // Live Announcements from storageService
  const [announcements, setAnnouncements] = useState(() => getAnnouncements())
  const [annIndex, setAnnIndex] = useState(0)
  const [spokenIntroBanner, setSpokenIntroBanner] = useState(null)

  // Real-time ticking clock
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])

  // Live storage event + backend polling for separate-device real-time sync
  useEffect(() => {
    const initialList = getWaitingList()
    waitingListRef.current = initialList
    processQueueTransitions(initialList)
    checkRecallTrigger(initialList)

    // Initial live fetch for cases, overview & notices on separate TV devices
    api.getCases().then((data) => {
      if (Array.isArray(data)) setCases(data)
    }).catch(() => {})
    api.getOverview().then((res) => {
      if (res?.data?.totalCases !== undefined) {
        setOverviewTotalCases(Number(res.data.totalCases) || 0)
      }
    }).catch(() => {})
    api.getAnnouncements().then((annData) => {
      if (Array.isArray(annData)) setAnnouncements(annData)
    }).catch(() => {})

    const unsub = onStorageUpdate(() => {
      setCases(getCases())
      const latest = getWaitingList()
      waitingListRef.current = latest
      setWaitingList(latest)
      processQueueTransitions(latest)
      checkRecallTrigger(latest)
      setAnnouncements(getAnnouncements())
    })

    const onStorageEvt = (e) => {
      if (e.key === 'legalcase_tv_recall' || e.key === 'legalcase_tv_call_event') {
        const latest = getWaitingList()
        waitingListRef.current = latest
        checkRecallTrigger(latest)
      } else if (e.key === 'legalcase_waiting_list_v2') {
        const latest = getWaitingList()
        waitingListRef.current = latest
        setWaitingList(latest)
        processQueueTransitions(latest)
      } else if (e.key === 'legalcase_announcements_v2') {
        setAnnouncements(getAnnouncements())
      }
    }
    window.addEventListener('storage', onStorageEvt)

    // Flush any deferred announcement when user switches back to the TV Display tab
    const flushPendingOnVisible = () => {
      if (typeof document !== 'undefined' && document.hidden) return
      if (pendingAnnounceRef.current && audioEnabledRef.current) {
        const { calledItem, fullList } = pendingAnnounceRef.current
        pendingAnnounceRef.current = null
        setVoiceWarning('')
        // Verify against the latest live waiting list before announcing
        const liveList = waitingListRef.current.length > 0 ? waitingListRef.current : fullList
        const stillCalled = liveList.find(
          (w) => String(w.id) === String(calledItem.id) && w.status === 'In Consultation'
        )
        if (stillCalled) {
          announceClientCall(stillCalled, liveList, { force: true })
        }
      }
    }
    document.addEventListener('visibilitychange', flushPendingOnVisible)
    window.addEventListener('focus', flushPendingOnVisible)

    // Silently unlock speechSynthesis on any user interaction when audioEnabled is true
    const onFirstClick = () => {
      if (audioEnabledRef.current && !voiceQueue.audioUnlocked) {
        voiceQueue.unlockAudio()
      }
      flushPendingOnVisible()
    }
    window.addEventListener('pointerdown', onFirstClick, { passive: true })

    // Backend polling every 3.5s for cross-device TV display, notices & overview sync
    const pollTimer = setInterval(() => {
      Promise.all([
        api.getWaitingList().catch(() => null),
        api.getAnnouncements().catch(() => null),
        api.getOverview().catch(() => null),
      ]).then(([wlData, annData, ovData]) => {
        if (Array.isArray(wlData)) {
          waitingListRef.current = wlData
          setWaitingList(wlData)
          processQueueTransitions(wlData)
          checkRecallTrigger(wlData)
        }
        if (Array.isArray(annData)) {
          setAnnouncements(annData)
        }
        if (ovData?.data?.totalCases !== undefined) {
          setOverviewTotalCases(Number(ovData.data.totalCases) || 0)
        }
      }).catch(() => { })
    }, 3500)

    return () => {
      unsub()
      window.removeEventListener('storage', onStorageEvt)
      document.removeEventListener('visibilitychange', flushPendingOnVisible)
      window.removeEventListener('focus', flushPendingOnVisible)
      window.removeEventListener('pointerdown', onFirstClick)
      clearInterval(pollTimer)
      voiceQueue.clearAll()
    }
  }, [processQueueTransitions, checkRecallTrigger, announceClientCall])

  // Continuous smooth auto-scroll for Emergency and Conference queue lists
  useEffect(() => {
    const state = {
      emergency: { pos: 0, pauseUntil: 0 },
      conference: { pos: 0, pauseUntil: 0 },
    }
    let lastTs = performance.now()
    let rafId = 0

    const step = (nowTs) => {
      const dt = Math.min((nowTs - lastTs) / 1000, 0.1)
      lastTs = nowTs

      ;[
        { key: 'emergency', el: emergencyListRef.current },
        { key: 'conference', el: conferenceListRef.current },
      ].forEach(({ key, el }) => {
        if (!el || hoveredListRef.current[key]) return
        const maxScroll = el.scrollHeight - el.clientHeight
        if (maxScroll <= 2) {
          state[key].pos = 0
          return
        }
        if (nowTs < state[key].pauseUntil) return

        state[key].pos += 36 * dt
        if (state[key].pos >= maxScroll) {
          el.scrollTop = maxScroll
          state[key].pos = 0
          state[key].pauseUntil = nowTs + 1200
        } else {
          el.scrollTop = state[key].pos
        }
      })

      rafId = requestAnimationFrame(step)
    }

    rafId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(rafId)
  }, [])

  // Track Fullscreen state changes (button or Esc key)
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const toggleFullscreen = () => {
    // Reuse Fullscreen TV click to unlock browser audio autoplay
    voiceQueue.unlockAudio()
    setAudioEnabled(true)
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => { })
    } else {
      document.exitFullscreen().catch(() => { })
    }
  }

  const toggleAudio = () => {
    if (!audioEnabled) {
      voiceQueue.unlockAudio()
      setAudioEnabled(true)
      try { localStorage.setItem('legalcase_tv_audio_enabled', 'true') } catch { }
    } else {
      stopGapMusic()
      voiceQueue.clearAll()
      if (isNoticeSpeakingRef.current && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.cancel() } catch {}
        isNoticeSpeakingRef.current = false
      }
      setAudioEnabled(false)
      try { localStorage.setItem('legalcase_tv_audio_enabled', 'false') } catch { }
    }
  }

  const toggleLanguage = (code) => {
    setSelectedLangs((prev) => {
      let next
      if (prev.includes(code)) {
        if (prev.length === 1) return prev // Keep at least 1 language active
        next = prev.filter((c) => c !== code)
      } else {
        next = [...prev, code]
      }
      try { localStorage.setItem('legalcase_tv_langs', JSON.stringify(next)) } catch { }
      return next
    })
  }

  // Sort announcements so Urgent notices are shown with higher priority
  const sortedAnnouncements = useMemo(() => {
    return [...announcements].sort((a, b) => {
      if (a.priority === 'Urgent' && b.priority !== 'Urgent') return -1
      if (a.priority !== 'Urgent' && b.priority === 'Urgent') return 1
      return 0
    })
  }, [announcements])

  useEffect(() => {
    sortedAnnouncementsRef.current = sortedAnnouncements
  }, [sortedAnnouncements])

  const currentAnn = sortedAnnouncements[annIndex % (sortedAnnouncements.length || 1)] || {
    headline: 'Welcome to Advocate Anupam Maity Chambers',
    text: 'Please wait comfortably while consultation slots are prepared.',
    tag: 'Chamber Advisory',
    priority: 'Normal',
    date: 'Today',
  }

  const displayedAnn = spokenIntroBanner || currentAnn

  // Smart Priority Auto-Rotation:
  // Urgent announcements get 14,000ms (14s), Normal get 7,500ms (7.5s)
  const currentDuration = displayedAnn.priority === 'Urgent' ? 14000 : 7500

  // Alternating Idle Voice-Over loop between consultancy calls:
  // Step 0: All Active Notices one by one -> (5s gap) -> Step 1: Advocate Profile & Live Successful Cases -> (5s gap) -> Repeat
  useEffect(() => {
    let cancelled = false
    let repeatTimer = null
    let betweenNoticeTimer = null
    const ADVOCATE_EXPERIENCE_YEARS = 15

    const scheduleNext = (delayMs) => {
      if (cancelled) return
      if (repeatTimer) clearTimeout(repeatTimer)
      repeatTimer = setTimeout(speakIdleStep, delayMs)
    }

    const speakUtterancesSequentially = (items, onAllDone) => {
      if (cancelled || items.length === 0) {
        onAllDone()
        return
      }
      const [first, ...rest] = items
      if (first.bannerOverride) {
        setSpokenIntroBanner(first.bannerOverride)
      } else if (typeof first.annIdx === 'number') {
        setSpokenIntroBanner(null)
        setAnnIndex(first.annIdx)
      } else {
        setSpokenIntroBanner(null)
      }
      try {
        const utter = new SpeechSynthesisUtterance(first.text)
        activeUtteranceRef.current = utter
        const voices = window.speechSynthesis.getVoices() || []
        const matched = pickBestVoice(first.lang, voices)
        if (matched) {
          utter.voice = matched
          utter.lang = matched.lang
        } else {
          utter.lang = first.lang
        }
        utter.rate = 1.0
        utter.pitch = 1.0
        utter.volume = 0.85

        let stepDone = false
        let stepSafetyTimer = null
        const next = () => {
          if (stepDone) return
          stepDone = true
          if (activeUtteranceRef.current === utter) {
            activeUtteranceRef.current = null
          }
          if (stepSafetyTimer) clearTimeout(stepSafetyTimer)
          if (cancelled) return
          if (!isNoticeSpeakingRef.current) {
            // Interrupted by a client consultation call: resume idle loop after client call finishes
            scheduleNext(7500)
            return
          }
          if (rest.length > 0) {
            const atNoticeBoundary = rest[0]?.annIdx !== first.annIdx || first.annIdx === undefined
            if (atNoticeBoundary && deferredClientCallsRef.current.length > 0) {
              // Save remaining notices/items so they continue right after the client announcement finishes
              remainingIdleItemsRef.current = rest
              onAllDone()
              return
            }
            const gapMs = typeof first.annIdx === 'number' ? 1200 : 350
            betweenNoticeTimer = setTimeout(() => {
              if (!cancelled && isNoticeSpeakingRef.current) {
                speakUtterancesSequentially(rest, onAllDone)
              }
            }, gapMs)
          } else {
            onAllDone()
          }
        }
        stepSafetyTimer = setTimeout(next, Math.max(10000, first.text.length * 150))
        utter.onend = next
        utter.onerror = next
        try {
          if (window.speechSynthesis.paused) window.speechSynthesis.resume()
        } catch {
          /* ignore */
        }
        window.speechSynthesis.speak(utter)
      } catch {
        onAllDone()
      }
    }

    const speakIdleStep = () => {
      if (cancelled) return
      if (!audioEnabledRef.current || (typeof document !== 'undefined' && document.hidden)) {
        scheduleNext(7500)
        return
      }
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
      if (voiceQueue.isSpeaking || voiceQueue.queue.length > 0 || isNoticeSpeakingRef.current) {
        scheduleNext(1500)
        return
      }

      const items = []
      if (remainingIdleItemsRef.current.length > 0) {
        items.push(...remainingIdleItemsRef.current.splice(0))
      } else {
        const step = idleStepRef.current % 2
        idleStepRef.current = (step + 1) % 2

        if (step === 0) {
          const activeNotices = sortedAnnouncementsRef.current || []
          if (activeNotices.length > 0) {
            activeNotices.forEach((ann, idx) => {
              const noticeText = normalizeNoticeForSpeech(ann.headline, ann.text || ann.message)
              if (noticeText) {
                const lang = detectSpeechLang(noticeText)
                const chunks = splitLongSpeechText(noticeText, 200)
                chunks.forEach((chunkText) => {
                  items.push({ lang, text: chunkText, annIdx: idx })
                })
              }
            })
          } else {
            items.push({
              lang: 'en-IN',
              text: 'Welcome to Advocate Anupam Maity Chambers. Please wait comfortably while consultation slots are prepared.',
            })
          }
        } else {
          const liveCases = successfulCasesRef.current || 0
          const introBanner = {
            id: 'advocate-chamber-intro',
            headline: 'Welcome to Advocate Anupam Maity Chambers',
            text: `Advocate High Court, Contai Court & District Judges Court — Serving clients with over ${ADVOCATE_EXPERIENCE_YEARS} years of legal experience and ${liveCases.toLocaleString('en-IN')} successful cases handled.`,
            tag: 'Chamber Profile',
            priority: 'Normal',
            date: 'Live Chamber Update',
          }
          items.push({
            lang: 'hi-IN',
            text: `अधिवक्ता अनुपम माइती के चैंबर में आपका स्वागत है। हाई कोर्ट, कोंटाई कोर्ट और डिस्ट्रिक्ट जज कोर्ट के अधिवक्ता, जो पिछले ${ADVOCATE_EXPERIENCE_YEARS} वर्षों के अनुभव के साथ अब तक ${liveCases} सफल मामलों का संचालन कर चुके हैं।`,
            bannerOverride: introBanner,
          })
          items.push({
            lang: 'en-IN',
            text: `Welcome to the chambers of Advocate Anupam Maity, Advocate High Court, Contai Court and District Judges Court, serving clients with over ${ADVOCATE_EXPERIENCE_YEARS} years of legal experience and ${liveCases} successful cases handled.`,
            bannerOverride: introBanner,
          })
        }
      }

      if (items.length === 0) {
        scheduleNext(7500)
        return
      }

      stopGapMusic()
      isNoticeSpeakingRef.current = true
      speakUtterancesSequentially(items, () => {
        isNoticeSpeakingRef.current = false
        let playedClientCall = false
        if (deferredClientCallsRef.current.length > 0) {
          const nextCalls = deferredClientCallsRef.current.splice(0)
          const liveList = waitingListRef.current
          nextCalls.forEach((c) => {
            const liveItem = liveList.find(
              (w) => String(w.id) === String(c.calledItem?.id) && w.status === 'In Consultation'
            )
            if (liveItem) {
              playedClientCall = true
              announceClientCall(liveItem, liveList, { force: true })
            }
          })
        }
        const nextDelay = playedClientCall || remainingIdleItemsRef.current.length > 0 ? 1500 : 7500
        if (nextDelay === 7500 && audioEnabledRef.current && !(typeof document !== 'undefined' && document.hidden)) {
          startGapMusic()
        }
        scheduleNext(nextDelay)
      })
    }

    scheduleNext(2000)
    return () => {
      cancelled = true
      stopGapMusic()
      if (repeatTimer) clearTimeout(repeatTimer)
      if (betweenNoticeTimer) clearTimeout(betweenNoticeTimer)
      if (isNoticeSpeakingRef.current) {
        isNoticeSpeakingRef.current = false
        try {
          window.speechSynthesis?.cancel()
        } catch {
          /* ignore */
        }
      }
    }
  }, [announceClientCall])

  useEffect(() => {
    if (sortedAnnouncements.length <= 1) return
    const timer = setTimeout(() => {
      if (!isNoticeSpeakingRef.current) {
        setAnnIndex((prev) => (prev + 1) % sortedAnnouncements.length)
      }
    }, currentDuration)
    return () => clearTimeout(timer)
  }, [annIndex, sortedAnnouncements.length, currentDuration])

  const todayStr = new Date().toISOString().split('T')[0]

  // Assign fixed daily token numbers before filtering out Completed clients
  const tokenizedQueue = useMemo(() => buildTokenizedDailyQueue(waitingList, todayStr), [waitingList, todayStr])
  const activeWaiting = useMemo(
    () => tokenizedQueue.filter((w) => w.status === 'Waiting' || w.status === 'In Consultation'),
    [tokenizedQueue]
  )

  const emergencyList = useMemo(() => activeWaiting.filter((w) => w.consultancyType === 'Emergency'), [activeWaiting])
  const conferenceList = useMemo(() => activeWaiting.filter((w) => w.consultancyType !== 'Emergency'), [activeWaiting])

  const hasEmergency = emergencyList.length > 0
  const hasConference = conferenceList.length > 0
  const bothEmpty = !hasEmergency && !hasConference

  const todayCases = useMemo(() => cases.filter((c) => c.nextDate === todayStr), [cases, todayStr])
  const successfulCasesCount = useMemo(() => {
    const disposedCasesCount = cases.filter((c) =>
      /disposed|decided|won|closed|success|completed|settled/i.test(
        `${c.status || ''} ${c.stage || ''} ${c.forPurpose || ''}`
      )
    ).length
    return disposedCasesCount > 0 ? disposedCasesCount : (overviewTotalCases || cases.length)
  }, [cases, overviewTotalCases])

  useEffect(() => {
    successfulCasesRef.current = successfulCasesCount
  }, [successfulCasesCount])

  return (
    <div className="tv-root">
      {/* Full-Screen Responsive Advocate Logo Watermark */}
      <div className="tv-watermark-layer" aria-hidden="true">
        <div className="tv-watermark-seal">
          <svg viewBox="0 0 200 200" className="tv-watermark-svg" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="100" r="94" stroke="currentColor" strokeWidth="2.5" strokeDasharray="6 4" />
            <circle cx="100" cy="100" r="84" stroke="currentColor" strokeWidth="1.5" />
            {/* Scales of Justice Emblem */}
            <line x1="100" y1="36" x2="100" y2="128" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
            <line x1="66" y1="54" x2="134" y2="54" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
            <path d="M66 54 L50 88 H82 Z" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
            <path d="M134 54 L118 88 H150 Z" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" />
            <path d="M50 88 Q66 102 82 88" stroke="currentColor" strokeWidth="2.8" fill="none" />
            <path d="M118 88 Q134 102 150 88" stroke="currentColor" strokeWidth="2.8" fill="none" />
            <rect x="78" y="128" width="44" height="7" rx="3" fill="currentColor" />
            <text x="100" y="154" textAnchor="middle" fill="currentColor" fontSize="13" fontWeight="900" letterSpacing="2.5">
              ADVOCATE
            </text>
            <text x="100" y="169" textAnchor="middle" fill="currentColor" fontSize="8.5" fontWeight="700" letterSpacing="1.6">
              ANUPAM MAITY
            </text>
          </svg>
        </div>
      </div>

      {/* Top Header */}
      <header className="tv-header">
        <div className="tv-brand-row">
          <div className="tv-logo-box">
            <Scale size={34} strokeWidth={2.4} />
          </div>
          <div>
            <h1 className="tv-chambers-name">
              {displayLang === 'bn'
                ? (String(office.name || '').trim().toUpperCase() === 'ANUPAM MAITY' ? t.advocateName : toDisplayText(office.name))
                : office.name}
            </h1>
            <div className="tv-chambers-sub">
              <span>{t.advocateRole}</span>
              <span>·</span>
              <MapPin size={14} color="#f59e0b" />
              <span>
                {displayLang === 'bn'
                  ? (String(office.chamber || '').includes('Contai') ? t.advocateChamber : toDisplayText(office.chamber || office.address))
                  : (office.chamber || office.address)}
              </span>
              <span>·</span>
              <Phone size={14} color="#f59e0b" />
              <span>{office.phone}</span>
            </div>
          </div>
        </div>

        <div className="tv-header-actions">
          <div className="tv-clock-box">
            <div className="tv-time">
              {now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </div>
            <div className="tv-date">
              {now.toLocaleDateString(displayLang === 'bn' ? 'bn-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </div>
          </div>

          {/* Fullscreen Toggle Button */}
          <button
            type="button"
            className="tv-fs-btn"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter TV Fullscreen Mode'}
          >
            {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
            <span>{isFullscreen ? t.exitTv : t.fullscreenTv}</span>
          </button>
        </div>
      </header>

      {/* ==========================================================================
          UPGRADED HERO ANNOUNCEMENT PRESENTATION CARD
          Prominent Headline, Multi-Line Message (Zero Clipping), Date & Smart Progress
          ========================================================================== */}
      <section
        className={`tv-announcement-card ${displayedAnn.priority === 'Urgent' ? 'urgent' : 'normal'}`}
        key={displayedAnn.id || annIndex}
      >
        <div className="tv-ann-meta-row">
          <div className="tv-ann-meta-left">
            <span className="tv-ann-tag">
              {displayedAnn.priority === 'Urgent' ? <Flame size={13} /> : <BellRing size={13} />}
              <span>
                {spokenIntroBanner
                  ? t.chamberProfile
                  : (displayLang === 'bn' && (!displayedAnn.tag || /^chamber advisory$/i.test(displayedAnn.tag))
                      ? t.chamberNotice
                      : toDisplayText(displayedAnn.tag || (displayedAnn.priority === 'Urgent' ? t.urgentNotice : t.chamberNotice)))}
              </span>
            </span>
            <span className="tv-ann-date">
              📅 {displayLang === 'bn' && (!displayedAnn.date || /^today$/i.test(displayedAnn.date)) ? t.today : (displayedAnn.date || t.today)}
            </span>
          </div>

          <div className="tv-ann-meta-right">
            <span className="tv-ann-counter">
              {spokenIntroBanner
                ? t.chamberProfile
                : t.noticeOf((annIndex % (sortedAnnouncements.length || 1)) + 1, sortedAnnouncements.length || 1)}
            </span>
            <div className="tv-ann-dots">
              {sortedAnnouncements.map((_, i) => (
                <span key={i} className={`tv-ann-dot ${!spokenIntroBanner && i === annIndex % sortedAnnouncements.length ? 'active' : ''}`} />
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '260px' }}>
            <h2 className="tv-ann-headline">
              {spokenIntroBanner
                ? t.welcomeBannerHeadline
                : (displayLang === 'bn' && displayedAnn.headline === 'Welcome to Advocate Anupam Maity Chambers'
                    ? t.welcomeBannerHeadline
                    : toDisplayText(displayedAnn.headline))}
            </h2>
            <p className="tv-ann-message">
              {spokenIntroBanner
                ? t.welcomeBannerText(successfulCasesCount)
                : (displayLang === 'bn' && String(displayedAnn.text || '').startsWith('Welcome to Advocate Anupam Maity Chambers')
                    ? t.defaultFallbackText
                    : toDisplayText(displayedAnn.text))}
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              padding: '10px 18px',
              borderRadius: '12px',
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(52, 211, 153, 0.35)',
              flexShrink: 0,
            }}
          >
            <CheckCircle2 size={22} color="#34d399" />
            <div>
              <div style={{ fontSize: '11px', fontWeight: '700', letterSpacing: '0.6px', textTransform: 'uppercase', color: '#a7f3d0' }}>
                {t.successfulCases}
              </div>
              <div style={{ fontSize: '22px', fontWeight: '900', color: '#ffffff', lineHeight: 1.1 }}>
                {successfulCasesCount.toLocaleString('en-IN')}
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic Rotation Progress Bar */}
        <div className="tv-progress-track">
          <div
            className="tv-progress-fill"
            key={`${displayedAnn.id}-${annIndex}`}
            style={{
              animation: `tvProgress ${currentDuration}ms linear forwards`,
            }}
          />
        </div>
      </section>

      {/* Main Dynamic Display Grid */}
      <main className={`tv-main-grid ${hasEmergency && hasConference ? 'two-cols' : 'single-col'}`}>
        {/* Condition 1: Emergency Consultancy List (Shown ONLY if not empty) */}
        {hasEmergency && (
          <section className="tv-queue-card emergency">
            <div className="tv-qc-header">
              <div className="tv-qc-title-wrap">
                <div className="tv-qc-icon-badge">
                  <AlertCircle size={22} strokeWidth={2.4} />
                </div>
                <div>
                  <h3 className="tv-qc-heading">{t.emergencyHeading}</h3>
                  <div className="tv-qc-sub">{t.emergencySub}</div>
                </div>
              </div>
              <span className="tv-qc-count-badge">
                {t.urgentBadge(emergencyList.length)}
              </span>
            </div>

            <div
              className="tv-items-list"
              ref={emergencyListRef}
              onMouseEnter={() => { hoveredListRef.current.emergency = true }}
              onMouseLeave={() => { hoveredListRef.current.emergency = false }}
            >
              {emergencyList.map((item, idx) => (
                <div key={item.id} className={`tv-item-row ${item.status === 'In Consultation' ? 'in-consultation' : ''}`}>
                  <div className="tv-item-token-name">
                    <div className="tv-token-pill">{item.tokenNo}</div>
                    <div>
                      <div className="tv-client-title">{toDisplayText(item.clientName)}</div>
                      <div className="tv-client-purpose">{(item.purpose || item.address) ? toDisplayText(item.purpose || item.address) : t.emergencyMatter}</div>
                    </div>
                  </div>
                  <div className="tv-item-slot-wrap">
                    <span className="tv-slot-badge">{item.timeSlot || t.immediate}</span>
                    <div className="tv-item-indicator" style={{ color: '#fca5a5' }}>
                      {item.status === 'In Consultation'
                        ? t.inConsultation
                        : idx === 0
                          ? t.inProgressNext
                          : t.priorityQueue}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Condition 2: Conference Consultancy List (Shown ONLY if not empty) */}
        {hasConference && (
          <section className="tv-queue-card conference">
            <div className="tv-qc-header">
              <div className="tv-qc-title-wrap">
                <div className="tv-qc-icon-badge">
                  <Users size={22} strokeWidth={2.4} />
                </div>
                <div>
                  <h3 className="tv-qc-heading">{t.conferenceHeading}</h3>
                  <div className="tv-qc-sub">{t.conferenceSub}</div>
                </div>
              </div>
              <span className="tv-qc-count-badge">
                {t.clientsInChamber(conferenceList.length)}
              </span>
            </div>

            <div
              className="tv-items-list"
              ref={conferenceListRef}
              onMouseEnter={() => { hoveredListRef.current.conference = true }}
              onMouseLeave={() => { hoveredListRef.current.conference = false }}
            >
              {conferenceList.map((item, idx) => (
                <div key={item.id} className={`tv-item-row ${item.status === 'In Consultation' ? 'in-consultation' : ''}`}>
                  <div className="tv-item-token-name">
                    <div className="tv-token-pill">{item.tokenNo}</div>
                    <div>
                      <div className="tv-client-title">{toDisplayText(item.clientName)}</div>
                      <div className="tv-client-purpose">{(item.purpose || item.address) ? toDisplayText(item.purpose || item.address) : t.chamberConsultation}</div>
                    </div>
                  </div>
                  <div className="tv-item-slot-wrap">
                    <span className="tv-slot-badge">{item.timeSlot || t.scheduled}</span>
                    <div className="tv-item-indicator" style={{ color: '#93c5fd' }}>
                      {item.status === 'In Consultation'
                        ? t.inConsultation
                        : idx === 0 && !hasEmergency
                          ? t.nextInLine
                          : t.position(item.tokenNo)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Condition 3: Both Queues Empty (Clean Welcome State) */}
        {bothEmpty && (
          <section className="tv-both-empty-card">
            <div className="tv-empty-icon-ring">
              <Sparkles size={36} />
            </div>
            <h2 className="tv-empty-title">{t.welcomeTitle}</h2>
            <p className="tv-empty-desc">
              {t.welcomeDesc}
            </p>
            <div style={{ marginTop: '16px', display: 'flex', gap: '14px' }}>
              <span className="tv-live-sync-pill">
                <span className="tv-live-dot" />
                <span>{t.receptionReady}</span>
              </span>
            </div>
          </section>
        )}

        {/* Scoped List-Area-Only Animated Announcement Popup */}
        {activeSpotlight && (
          <div
            key={activeSpotlight.key}
            className={`tv-spotlight-overlay ${activeSpotlight.isEmergency ? 'emergency' : 'conference'}`}
          >
            <div className="tv-spotlight-card">
              <div className="tv-spotlight-badge">
                <span className="tv-live-dot" />
                <span>{t.inConsultation}</span>
              </div>

              <div className="tv-spotlight-token-row">
                <div className="tv-spotlight-token">{activeSpotlight.tokenNo}</div>
              </div>

              <div className="tv-spotlight-name">
                {toDisplayText(activeSpotlight.clientName)}
              </div>

              {activeSpotlight.purpose && (
                <div className="tv-spotlight-purpose">
                  {toDisplayText(activeSpotlight.purpose)}
                </div>
              )}

              {activeSpotlight.nextClientName && (
                <div className="tv-spotlight-next">
                  <span>{t.nextInLine}:</span>
                  <strong>{activeSpotlight.nextToken} {toDisplayText(activeSpotlight.nextClientName)}</strong>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Footer Navigation & Status Bar */}
      <footer className="tv-footer">
        <div className="tv-footer-left">
          <button
            type="button"
            className="tv-back-btn"
            onClick={() => navigate('/dashboard')}
          >
            <ArrowLeft size={14} />
            <span>{t.advocateConsole}</span>
          </button>

          {todayCases.length > 0 && (
            <div className="tv-hearings-tag">
              <Briefcase size={13} />
              <span>{t.todayHearings(todayCases.length)}</span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', position: 'relative' }}>
          {voiceWarning && (
            <span style={{ fontSize: '11px', color: '#fbbf24', background: 'rgba(245,158,11,0.12)', padding: '4px 10px', borderRadius: '999px', border: '1px solid rgba(245,158,11,0.3)' }}>
              {voiceWarning}
            </span>
          )}

          {/* Screen Display Language Toggle (বাংলা / EN) */}
          <button
            type="button"
            onClick={toggleDisplayLang}
            title={t.screenToggleTitle}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '6px 12px', borderRadius: '999px', cursor: 'pointer', fontSize: '12px', fontWeight: '700',
              background: displayLang === 'bn' ? 'rgba(59, 130, 246, 0.18)' : 'rgba(255, 255, 255, 0.1)',
              color: displayLang === 'bn' ? '#93c5fd' : '#f8fafc',
              border: displayLang === 'bn' ? '1px solid rgba(59, 130, 246, 0.4)' : '1px solid rgba(255, 255, 255, 0.2)',
            }}
          >
            <Globe size={13} />
            <span>{displayLang === 'bn' ? 'Screen: বাংলা' : 'Screen: EN'}</span>
          </button>

          {/* Minimal Audio Enable/Mute Pill */}
          <button
            type="button"
            onClick={toggleAudio}
            title={audioEnabled ? 'Mute Voice Announcements' : 'Enable Voice Announcements'}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '6px 12px', borderRadius: '999px', cursor: 'pointer', fontSize: '12px', fontWeight: '600',
              background: audioEnabled ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 158, 11, 0.16)',
              color: audioEnabled ? '#34d399' : '#fbbf24',
              border: audioEnabled ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(245, 158, 11, 0.4)',
            }}
          >
            {audioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            <span>{audioEnabled ? t.audioOn : t.enableAudio}</span>
          </button>

          {/* Minimal Language Selector Pill */}
          <button
            type="button"
            onClick={() => setShowLangMenu((v) => !v)}
            title="Select Announcement Languages"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '6px 12px', borderRadius: '999px', cursor: 'pointer', fontSize: '12px', fontWeight: '600',
              background: 'rgba(255, 255, 255, 0.08)', color: '#e2e8f0',
              border: '1px solid rgba(255, 255, 255, 0.16)',
            }}
          >
            <Globe size={13} />
            <span>{selectedLangs.map((c) => c.split('-')[0].toUpperCase()).join(' · ')}</span>
          </button>

          {showLangMenu && (
            <div style={{
              position: 'absolute', bottom: 'calc(100% + 10px)', right: 0, zIndex: 100,
              background: '#0f172a', border: '1px solid rgba(255,255,255,0.18)', borderRadius: '10px',
              padding: '10px 12px', minWidth: '225px', boxShadow: '0 12px 30px rgba(0,0,0,0.45)',
            }}>
              <div style={{ fontSize: '11px', fontWeight: '700', color: '#94a3b8', marginBottom: '8px', textTransform: 'uppercase' }}>
                Announcement Languages
              </div>
              {SUPPORTED_LANGUAGES.map((lang) => {
                const checked = selectedLangs.includes(lang.code)
                const avail = voiceAvail[lang.code]?.available
                return (
                  <label
                    key={lang.code}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      padding: '5px 4px', cursor: 'pointer', fontSize: '12px', color: '#f8fafc',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleLanguage(lang.code)}
                      />
                      <span>{lang.label} ({lang.native})</span>
                    </span>
                    <span style={{ fontSize: '10px', color: avail ? '#34d399' : '#f59e0b' }}>
                      {avail ? 'Ready' : 'No Voice'}
                    </span>
                  </label>
                )
              })}
            </div>
          )}

          <div className="tv-live-sync-pill">
            <span className="tv-live-dot" />
            <span>{t.liveSync}</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
