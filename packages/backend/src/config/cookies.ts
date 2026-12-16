import appConfig from '#config/app.js'

export default Object.freeze({
    default: {
        path: '/',
        httpOnly: true,
        secure: appConfig.secureCookies,
        maxAge: 3600,
        sameSite: 'Lax' as const,
    },
})
