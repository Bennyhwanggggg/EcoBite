Pod::Spec.new do |s|
  s.name = 'EcoBiteOnnxRuntime'
  s.version = '1.24.3'
  s.summary = 'Microsoft ONNX Runtime for iOS'
  s.homepage = 'https://github.com/microsoft/onnxruntime'
  s.license = { :type => 'MIT', :file => 'LICENSE' }
  s.author = 'Microsoft'
  s.platform = :ios, '16.4'
  s.source = {
    :http => "https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/#{s.version}/microsoft.ml.onnxruntime.#{s.version}.nupkg",
    :type => 'zip',
    :sha256 => 'e4ab3b236c1b803e1e7167fe9a75caa1b82a2fd4ae82abbd130937c07517bcdb'
  }
  s.prepare_command = 'unzip -q runtimes/ios/native/onnxruntime.xcframework.zip'
  s.vendored_frameworks = 'onnxruntime.xcframework'
  s.weak_frameworks = 'CoreML'
  s.libraries = 'c++'
end
