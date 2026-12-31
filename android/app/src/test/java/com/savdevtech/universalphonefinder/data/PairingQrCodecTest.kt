package com.savdevtech.universalphonefinder.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class PairingQrCodecTest {

    @Test
    fun encodesAndDecodesValidPairingUri() {
        val uuid = "54fe58bd-b0a7-412a-98b8-b7679a2dd56c"
        val code = "K7M4-Q9P2"
        val encoded = PairingQrCodec.encode(uuid, code)

        assertEquals("upt://pair?device=$uuid&code=$code", encoded)

        val decoded = PairingQrCodec.decode(encoded)
        assertNotNull(decoded)
        assertEquals(uuid, decoded!!.targetDeviceId)
        assertEquals(code, decoded.pairingCode)

        val legacyDecoded = PairingQrCodec.decode("upf://pair?device=$uuid&code=$code")
        assertNotNull(legacyDecoded)
        assertEquals(uuid, legacyDecoded!!.targetDeviceId)
    }

    @Test
    fun rejectsMalformedOrUnrelatedQrPayloads() {
        assertNull(PairingQrCodec.decode("https://evil.example.com/?device=123&code=ABCD-1234"))
        assertNull(PairingQrCodec.decode("upf://pair?device=not-a-uuid&code=K7M4-Q9P2"))
        assertNull(PairingQrCodec.decode("upf://pair?device=54fe58bd-b0a7-412a-98b8-b7679a2dd56c&code=12"))
        assertNull(PairingQrCodec.decode(""))
    }
}
