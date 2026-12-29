process.on('exit',()=>console.error('RSS='+process.resourceUsage().maxRSS));
