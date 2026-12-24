# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.22"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.22/foreman-darwin-arm64.tar.gz"
      sha256 "f9ff2ddb18b77a541af35a500b85156b0730a10529d5517fb181e79eaf986c0c"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.22/foreman-darwin-x64.tar.gz"
      sha256 "43db692ace10d3648a8ce569ccffdda7fe69324fbd20b7f596881b9c4aa0a9a8"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.22/foreman-linux-arm64.tar.gz"
      sha256 "21cc5af079bc36ba1100bd7d9e6242009b1ab602f0f083ab3f7392d77080b051"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.22/foreman-linux-x64.tar.gz"
      sha256 "d91e78ba5a3f48609bf413cce1ee8f69621c4ad52d33b39eb49d9cb61a848238"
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
