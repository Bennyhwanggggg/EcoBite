Pod::Spec.new do |s|
  s.name           = 'EcoBiteMealRecognition'
  s.version        = '1.0.0'
  s.summary        = 'Offline meal recognition for EcoBite'
  s.homepage       = 'https://github.com/Bennyhwanggggg/EcoBite'
  s.license        = { :type => 'MIT' }
  s.author         = 'EcoBite'
  s.source         = { :git => s.homepage }
  s.platform       = :ios, '16.4'
  s.swift_version  = '5.9'
  s.source_files   = 'ios/*.{swift,h,mm}'
  s.resources      = 'models/*'
  s.dependency 'ExpoModulesCore'
  s.dependency 'EcoBiteOnnxRuntime', '1.24.3'
end
