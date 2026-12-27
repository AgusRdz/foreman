# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.36"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.36/foreman-darwin-arm64.tar.gz"
      sha256 "83a36d32d0e1eb096f62a472431c5b940c66bd78389c3c2555e46f1173084c15"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.36/foreman-darwin-x64.tar.gz"
      sha256 "fc5d52d54ac825e1a90700c23b852a402f391774c616132f02dd2f895ea82e5d"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.36/foreman-linux-arm64.tar.gz"
      sha256 "d727a722f2faf3fca0b3d9b85ef0a07b67c1343593cf48939fc01cdc47c70a60"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.36/foreman-linux-x64.tar.gz"
      sha256 "78b0e57ab17b7caa3c853700c6e19bf4426d1fa6ede2e8532b67b299f1e55694"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end
