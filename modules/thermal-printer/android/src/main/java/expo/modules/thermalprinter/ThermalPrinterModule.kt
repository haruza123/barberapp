package expo.modules.thermalprinter

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.util.Base64
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException
import java.util.UUID

/**
 * Mengirim data ESC/POS mentah ke printer thermal lewat Bluetooth klasik (profil SPP).
 * Printer harus sudah dipasangkan (paired) di pengaturan Bluetooth Android.
 * Satu sambungan per cetakan: buka, kirim, tutup.
 */
class ThermalPrinterModule : Module() {
  private val printLock = Any()

  override fun definition() = ModuleDefinition {
    Name("ThermalPrinter")

    AsyncFunction<Boolean>("isBluetoothEnabled") {
      adapter()?.isEnabled == true
    }

    AsyncFunction<List<Map<String, String>>>("getPairedDevices") {
      pairedDevices()
    }

    AsyncFunction("print") { address: String, base64Data: String ->
      printBytes(address, Base64.decode(base64Data, Base64.DEFAULT))
    }
  }

  private fun adapter(): BluetoothAdapter? {
    val context = appContext.reactContext ?: return null
    val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    return manager?.adapter
  }

  @SuppressLint("MissingPermission")
  private fun pairedDevices(): List<Map<String, String>> {
    val bluetooth = adapter() ?: throw CodedException("ERR_BT_UNAVAILABLE", "Perangkat ini tidak punya Bluetooth.", null)
    if (!bluetooth.isEnabled) {
      throw CodedException("ERR_BT_OFF", "Bluetooth mati. Nyalakan Bluetooth lalu coba lagi.", null)
    }
    try {
      return bluetooth.bondedDevices.map { device ->
        mapOf(
          "address" to device.address,
          "name" to (device.name ?: device.address)
        )
      }
    } catch (e: SecurityException) {
      throw CodedException("ERR_BT_PERMISSION", "Izin Bluetooth belum diberikan.", e)
    }
  }

  @SuppressLint("MissingPermission")
  private fun printBytes(address: String, data: ByteArray) {
    val bluetooth = adapter() ?: throw CodedException("ERR_BT_UNAVAILABLE", "Perangkat ini tidak punya Bluetooth.", null)
    if (!bluetooth.isEnabled) {
      throw CodedException("ERR_BT_OFF", "Bluetooth mati. Nyalakan Bluetooth lalu coba lagi.", null)
    }

    synchronized(printLock) {
      var socket: BluetoothSocket? = null
      try {
        val device: BluetoothDevice = bluetooth.getRemoteDevice(address)
        try {
          bluetooth.cancelDiscovery()
        } catch (_: SecurityException) {
          // Tanpa izin BLUETOOTH_SCAN pencarian tidak bisa dihentikan; tidak menghalangi cetak.
        }

        socket = try {
          device.createRfcommSocketToServiceRecord(SPP_UUID).also { it.connect() }
        } catch (first: IOException) {
          // Sebagian printer murah menolak sambungan aman; coba sambungan biasa.
          device.createInsecureRfcommSocketToServiceRecord(SPP_UUID).also { it.connect() }
        }

        val out = socket!!.outputStream
        var offset = 0
        while (offset < data.size) {
          val length = minOf(CHUNK_SIZE, data.size - offset)
          out.write(data, offset, length)
          out.flush()
          offset += length
          // Penyangga printer kecil; jeda singkat mencegah struk terpotong.
          Thread.sleep(CHUNK_DELAY_MS)
        }
        // Beri waktu printer menerima sisa data sebelum sambungan ditutup.
        Thread.sleep(CLOSE_DELAY_MS)
      } catch (e: SecurityException) {
        throw CodedException("ERR_BT_PERMISSION", "Izin Bluetooth belum diberikan.", e)
      } catch (e: IllegalArgumentException) {
        throw CodedException("ERR_BT_ADDRESS", "Alamat printer tidak valid. Pilih ulang printer.", e)
      } catch (e: IOException) {
        throw CodedException(
          "ERR_BT_CONNECT",
          "Tidak bisa menyambung ke printer. Pastikan printer menyala, dekat, dan tidak sedang dipakai perangkat lain.",
          e
        )
      } finally {
        try {
          socket?.close()
        } catch (_: IOException) {
        }
      }
    }
  }

  companion object {
    private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    private const val CHUNK_SIZE = 512
    private const val CHUNK_DELAY_MS = 25L
    private const val CLOSE_DELAY_MS = 400L
  }
}
