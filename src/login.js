const form=document.querySelector('form'), toggle=document.querySelector('#toggle')
let register=false
toggle.onclick=()=>{
  register=!register
  const title=register?'Create an account':'Sign in'
  document.querySelector('h1').textContent=document.querySelector('#submit').textContent=title
  toggle.textContent=register?'Sign in instead':'Create an account'
  document.querySelector('#invite').hidden=!register || document.querySelector('#config').hidden
  form.elements.password.autocomplete=register?'new-password':'current-password'
  document.querySelector('#error').textContent=''
}
form.onsubmit=async event=>{
  event.preventDefault()
  toggle.disabled=document.querySelector('#submit').disabled=true
  try{
    const response=await fetch('/api/'+(register?'register':'login'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.fromEntries(new FormData(form)))})
    if(!response.ok)throw Error(await response.text())
    location.replace('/')
  }catch(error){document.querySelector('#error').textContent=error.message}
  finally{toggle.disabled=document.querySelector('#submit').disabled=false}
}
