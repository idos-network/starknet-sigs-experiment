import './style.css'
import { connect, disconnect } from '@starknet-io/get-starknet'
import { getStarknet } from '@starknet-io/get-starknet-core'
import type { StarknetWindowObject, TypedData } from '@starknet-io/types-js'
import { typedData as typedDataUtils, RpcProvider, verifyMessageInStarknet, ec } from 'starknet'

const connectBtn = document.getElementById('connect-btn') as HTMLButtonElement
const disconnectBtn = document.getElementById('disconnect-btn') as HTMLButtonElement
const connectionStatus = document.getElementById('connection-status') as HTMLParagraphElement
const accountAddress = document.getElementById('account-address') as HTMLParagraphElement
const signingSection = document.getElementById('signing-section') as HTMLDivElement
const messageInput = document.getElementById('message-input') as HTMLInputElement
const signBtn = document.getElementById('sign-btn') as HTMLButtonElement
const signatureOutput = document.getElementById('signature-output') as HTMLPreElement

// Verification elements
const verificationSection = document.getElementById('verification-section') as HTMLDivElement
const verifyMessageInput = document.getElementById('verify-message') as HTMLInputElement
const verifySignatureInput = document.getElementById('verify-signature') as HTMLTextAreaElement
const verifyAddressInput = document.getElementById('verify-address') as HTMLInputElement
const verifyPubkeyInput = document.getElementById('verify-pubkey') as HTMLInputElement
const verifyBtn = document.getElementById('verify-btn') as HTMLButtonElement
const verificationOutput = document.getElementById('verification-output') as HTMLDivElement

let connectedWallet: StarknetWindowObject | null = null
let currentAddress: string | null = null
let currentChainId: string | null = null

const starknet = getStarknet()

function createTypedData(message: string, chainId: string): TypedData {
  return {
    types: {
      StarkNetDomain: [
        { name: 'name', type: 'felt' },
        { name: 'version', type: 'felt' },
        { name: 'chainId', type: 'felt' },
      ],
      Message: [
        { name: 'content', type: 'felt' },
      ],
    },
    primaryType: 'Message',
    domain: {
      name: 'ReadyWalletDemo',
      version: '1',
      chainId: chainId,
    },
    message: {
      content: message,
    },
  }
}

async function connectWallet() {
  try {
    connectionStatus.textContent = 'Connecting...'
    
    const wallet = await connect({
      modalMode: 'alwaysAsk',
      modalTheme: 'dark',
    })
    
    if (wallet) {
      // Enable the wallet to get account access
      const enabledWallet = await starknet.enable(wallet)
      connectedWallet = enabledWallet
      
      // Get the connected account address
      const accounts = await enabledWallet.request({ type: 'wallet_requestAccounts' })
      const address = accounts[0]
      currentAddress = address
      
      // Get the current chainId
      currentChainId = await enabledWallet.request({ type: 'wallet_requestChainId' })
      console.log('Current chainId:', currentChainId)
      
      connectionStatus.textContent = `Connected to ${wallet.name}`
      accountAddress.textContent = `Account: ${address}`
      
      connectBtn.style.display = 'none'
      disconnectBtn.style.display = 'inline-block'
      signingSection.style.display = 'block'
      verificationSection.style.display = 'block'
      signatureOutput.textContent = ''
      verificationOutput.textContent = ''
      verificationOutput.className = ''
      
      // Pre-fill the verify address with connected account
      verifyAddressInput.value = address
      
      console.log('Connected wallet:', wallet)
      console.log('Account address:', address)
    } else {
      connectionStatus.textContent = 'Connection cancelled'
    }
  } catch (error) {
    console.error('Failed to connect:', error)
    connectionStatus.textContent = `Connection failed: ${error instanceof Error ? error.message : 'Unknown error'}`
  }
}

async function disconnectWallet() {
  try {
    if (connectedWallet) {
      await disconnect({ clearLastWallet: true })
      connectedWallet = null
      currentAddress = null
      currentChainId = null
    }
    
    connectionStatus.textContent = 'Not connected'
    accountAddress.textContent = ''
    signingSection.style.display = 'none'
    verificationSection.style.display = 'none'
    signatureOutput.textContent = ''
    messageInput.value = ''
    verifyMessageInput.value = ''
    verifySignatureInput.value = ''
    verifyAddressInput.value = ''
    verifyPubkeyInput.value = ''
    verificationOutput.textContent = ''
    verificationOutput.className = ''
    
    connectBtn.style.display = 'inline-block'
    disconnectBtn.style.display = 'none'
  } catch (error) {
    console.error('Failed to disconnect:', error)
  }
}

async function signMessage() {
  if (!connectedWallet || !currentAddress || !currentChainId) {
    signatureOutput.textContent = 'Error: Wallet not connected'
    return
  }
  
  const message = messageInput.value.trim()
  if (!message) {
    signatureOutput.textContent = 'Error: Please enter a message to sign'
    return
  }
  
  try {
    signatureOutput.textContent = 'Signing...'
    
    const typedData = createTypedData(message, currentChainId)
    
    // Request signature from wallet
    const signature = await connectedWallet.request({
      type: 'wallet_signTypedData',
      params: typedData,
    })
    
    signatureOutput.textContent = `Message: "${message}"\n\nSignature:\n${JSON.stringify(signature, null, 2)}`
    
    // Auto-fill verification fields
    verifyMessageInput.value = message
    verifySignatureInput.value = JSON.stringify(signature)
    verifyAddressInput.value = currentAddress
    
    console.log('Signature:', signature)
  } catch (error) {
    console.error('Failed to sign message:', error)
    signatureOutput.textContent = `Signing failed: ${error instanceof Error ? error.message : 'Unknown error'}`
  }
}

// Off-chain verification using ec.starkCurve.verify
// For Ready Wallet / Argent accounts:
// - Signature format: [signerType, reserved, pubKeyHash, r, s]
// - Public key: derive full key from stark key (x-coordinate) with odd y
function verifyOffChain(typedData: TypedData, signature: string[], starkKey: string, accountAddress: string): boolean {
  try {
    // Get the message hash
    const messageHash = typedDataUtils.getMessageHash(typedData, accountAddress)
    
    // Normalize the stark key - remove 0x prefix and pad to 64 chars
    const xHex = starkKey.startsWith('0x') ? starkKey.slice(2) : starkKey
    const paddedX = xHex.padStart(64, '0')
    
    // Extract r, s from signature
    // Ready Wallet format: [signerType, reserved, pubKeyHash, r, s]
    // Standard format: [r, s]
    let r: string, s: string
    
    if (signature.length >= 5) {
      // Ready Wallet / Argent extended format: r at [3], s at [4]
      r = signature[3]
      s = signature[4]
    } else if (signature.length === 2) {
      // Standard STARK signature format
      r = signature[0]
      s = signature[1]
    } else {
      console.error('Unsupported signature format with', signature.length, 'elements')
      return false
    }
    
    // Derive full public key from stark key (x-coordinate) with odd y
    const compressed = '03' + paddedX
    const point = ec.starkCurve.ProjectivePoint.fromHex(compressed)
    const fullPublicKey = point.toHex(false) // uncompressed format
    
    // Create signature and verify
    const sig = new ec.starkCurve.Signature(BigInt(r), BigInt(s))
    const isValid = ec.starkCurve.verify(sig, messageHash, fullPublicKey)
    
    if (isValid) {
      return true
    }
    
    // Fallback: try with even y if odd y didn't work
    try {
      const compressedEven = '02' + paddedX
      const pointEven = ec.starkCurve.ProjectivePoint.fromHex(compressedEven)
      const fullPublicKeyEven = pointEven.toHex(false)
      const isValidEven = ec.starkCurve.verify(sig, messageHash, fullPublicKeyEven)
      if (isValidEven) return true
    } catch {
      // Even y not valid for this x
    }
    
    return false
  } catch (error) {
    console.error('Off-chain verification error:', error)
    return false
  }
}

async function verifySignature() {
  if (!currentChainId || !connectedWallet) {
    verificationOutput.textContent = 'Error: Wallet not connected'
    verificationOutput.className = 'error'
    return
  }
  
  const message = verifyMessageInput.value.trim()
  const signatureStr = verifySignatureInput.value.trim()
  const address = verifyAddressInput.value.trim() || currentAddress
  const publicKey = verifyPubkeyInput.value.trim()
  
  if (!message) {
    verificationOutput.textContent = 'Error: Please enter the message'
    verificationOutput.className = 'error'
    return
  }
  
  if (!signatureStr) {
    verificationOutput.textContent = 'Error: Please enter the signature'
    verificationOutput.className = 'error'
    return
  }
  
  if (!address) {
    verificationOutput.textContent = 'Error: Please enter the account address'
    verificationOutput.className = 'error'
    return
  }
  
  try {
    verificationOutput.textContent = 'Verifying...'
    verificationOutput.className = ''
    
    // Parse the signature
    let signature: string[]
    try {
      signature = JSON.parse(signatureStr)
      if (!Array.isArray(signature)) {
        throw new Error('Signature must be an array')
      }
    } catch {
      verificationOutput.textContent = 'Error: Invalid signature format. Must be a JSON array.'
      verificationOutput.className = 'error'
      return
    }
    
    // Create the typed data
    const typedData = createTypedData(message, currentChainId)
    
    // Get the message hash
    const messageHash = typedDataUtils.getMessageHash(typedData, address)
    console.log('Message hash:', messageHash)
    console.log('Signature:', signature)
    console.log('Public key from field:', publicKey)
    
    // Determine RPC endpoint based on chainId
    const isMainnet = currentChainId === 'SN_MAIN' || 
                      currentChainId === '0x534e5f4d41494e' || 
                      currentChainId === '0x534E5F4D41494E'
    const rpcUrl = isMainnet 
      ? 'https://rpc.starknet.lava.build'
      : 'https://rpc.starknet-testnet.lava.build'
    
    console.log('Using RPC endpoint:', rpcUrl)
    const provider = new RpcProvider({ nodeUrl: rpcUrl })
    
    // First, check if the account contract is deployed
    let isContractDeployed = false
    try {
      const classHash = await provider.getClassHashAt(address)
      console.log('Contract class hash:', classHash)
      isContractDeployed = true
    } catch (e) {
      console.log('Contract not deployed:', e)
      isContractDeployed = false
    }
    
    // Strategy:
    // 1. If contract is deployed (smart account) → use on-chain verification
    // 2. If contract NOT deployed → use off-chain verification with public key
    
    if (isContractDeployed) {
      // On-chain verification for deployed smart accounts
      console.log('Using on-chain verification (deployed smart account)')
      
      const isValid = await verifyMessageInStarknet(provider, typedData, signature, address)
      
      if (isValid) {
        verificationOutput.textContent = '✓ Signature is VALID (on-chain verification)'
        verificationOutput.className = 'success'
      } else {
        verificationOutput.textContent = '✗ Signature is INVALID (on-chain verification)'
        verificationOutput.className = 'error'
      }
      
      console.log('On-chain verification result:', isValid)
    } else {
      // Off-chain verification for undeployed accounts
      if (!publicKey) {
        verificationOutput.textContent = 'Error: Account contract not deployed yet.\n\nPlease provide the full public key for off-chain verification.'
        verificationOutput.className = 'error'
        return
      }
      
      console.log('Using off-chain verification (undeployed account) with public key:', publicKey)
      const isValid = verifyOffChain(typedData, signature, publicKey, address!)
      
      if (isValid) {
        verificationOutput.textContent = '✓ Signature is VALID (off-chain verification)'
        verificationOutput.className = 'success'
      } else {
        verificationOutput.textContent = '✗ Signature is INVALID (off-chain verification)'
        verificationOutput.className = 'error'
      }
      
      console.log('Off-chain verification result:', isValid)
    }
  } catch (error) {
    console.error('Failed to verify:', error)
    verificationOutput.textContent = `Verification failed: ${error instanceof Error ? error.message : 'Unknown error'}`
    verificationOutput.className = 'error'
  }
}

connectBtn.addEventListener('click', connectWallet)
disconnectBtn.addEventListener('click', disconnectWallet)
signBtn.addEventListener('click', signMessage)
verifyBtn.addEventListener('click', verifySignature)
